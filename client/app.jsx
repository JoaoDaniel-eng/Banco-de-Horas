import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown, BarChart3, CalendarDays, Check, Clock3, FileSpreadsheet, Home, LogOut, Menu, Moon, Palette, PanelLeftClose, PanelLeftOpen, Plus, RefreshCw, Settings, Sun, Users, Wallet } from 'lucide-react';
import { attendanceDraftFromRecord, attendanceBreakPayload, plannedLunch, draftAfterShiftChange, scheduledDraft, scheduledRowsToAutoSave, shouldAutoSaveScheduled } from './attendance-payload.js';
import { createAttendanceAutosaver } from './attendance-autosave.js';
import { minutesLabel } from './formatters.js';
import { isNewVersionAvailable } from './version-check.js';
import { appearanceDefaults, isThemePhotoVisible, normalizeAppearance, themeLabels, themePhotos } from '../shared/appearance.js';

const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const monthNow = () => today().slice(0, 7);
const prettyDate = (date) => date ? new Intl.DateTimeFormat('pt-BR', { timeZone: 'UTC', day: '2-digit', month: 'short', year: 'numeric' }).format(new Date(`${date}T12:00:00Z`)) : '—';
const clock = (value) => value ? String(value).slice(0, 5) : '';
const shiftLabel = (shift) => shift ? `${shift.name} · ${shift.startTime}–${shift.endTime}` : 'Sem escala';
// Interface enxuta no dia a dia — ponto, banco, analistas e escalas —
// com as Configurações e a Personalização completas do Time Control
// antigo e a exportação em Excel do mês (Resumo + aba por analista).
// Calendário de escalas continua fora da tela (os dados históricos
// continuam no banco, sem serem apagados).
const defaultNav = [
  { id: 'dashboard', label: 'Dashboard', icon: Home },
  { id: 'attendance', label: 'Controle de ponto', icon: Clock3 },
  { id: 'bank', label: 'Banco de horas', icon: Wallet }, { id: 'analysts', label: 'Analistas', icon: Users },
  { id: 'schedule', label: 'Escalas', icon: CalendarDays },
  { id: 'personalization', label: 'Personalização', icon: Palette }, { id: 'settings', label: 'Configurações', icon: Settings },
];

async function api(path, options = {}) {
  const method = (options.method || 'GET').toUpperCase();
  const headers = { Accept: 'application/json', ...(options.body ? { 'Content-Type': 'application/json' } : {}), ...(options.headers || {}) };
  const csrf = options.csrf || window.__tcCsrf;
  if (!['GET', 'HEAD', 'OPTIONS'].includes(method) && csrf) headers['X-CSRF-Token'] = csrf;
  const response = await fetch(`/api${path}`, { ...options, method, headers, credentials: 'include', body: options.body ? JSON.stringify(options.body) : undefined });
  if (response.status === 204) return null;
  const data = await response.json().catch(() => ({}));
  if (!response.ok) { const error = new Error(data.message || `Falha na solicitação (${response.status}).`); error.status = response.status; error.code = data.error; throw error; }
  return data;
}

function IconButton({ title, children, ...props }) { return <button className="icon-button" aria-label={title} title={title} {...props}>{children}</button>; }
function Button({ children, tone = '', size = '', ...props }) { return <button className={`btn ${tone} ${size}`.trim()} {...props}>{children}</button>; }
function Person({ name, initials }) { return <div className="person"><div className="person-avatar">{initials || (name || '?').trim().split(/\s+/).map((part) => part[0]).slice(0, 2).join('').toUpperCase()}</div><span className="person-name">{name}</span></div>; }
function Stat({ label, value, note }) { return <div className="stat surface"><div className="stat-label">{label}</div><div className="stat-value number">{value}</div>{note && <div className="stat-note">{note}</div>}</div>; }
function Badge({ children, tone = '' }) { return <span className={`badge ${tone}`}><span className="dot" />{children}</span>; }
function PageHeading({ title, subtitle, eyebrow, children }) { return <div className="page-heading"><div><div className="eyebrow">{eyebrow}</div><h1>{title}</h1><p>{subtitle}</p></div>{children}</div>; }
// Faixa com a foto do tema. A intensidade controla a opacidade da imagem;
// o gradiente escuro por cima garante o contraste do título em qualquer tema.
function ThemeBanner({ theme, photoEnabled, photoOpacity, eyebrow, title, subtitle, children, preview = false }) {
  const photo = themePhotos[theme] || themePhotos.default;
  const visible = isThemePhotoVisible({ photoEnabled, photoOpacity });
  return <section className={`theme-banner ${preview ? 'preview' : ''}`} aria-label={preview ? `Prévia do banner do tema ${themeLabels[theme]}` : undefined}>
    {visible
      ? <img className="theme-banner-photo" src={photo.src} alt={photo.alt} style={{ opacity: Number(photoOpacity) / 100 }} loading={preview ? 'lazy' : 'eager'} decoding="async" />
      : <div className="theme-banner-photo theme-banner-off" role="img" aria-label={`Foto do tema ${themeLabels[theme]} desligada`} />}
    <div className="theme-banner-shade" aria-hidden="true" />
    <div className="theme-banner-content">
      <div><div className="eyebrow theme-banner-eyebrow">{eyebrow}</div><h1>{title}</h1><p>{subtitle}</p></div>
      {children}
    </div>
    {!visible && preview && <span className="theme-banner-off-note">Foto desligada — o Dashboard fica sem a faixa.</span>}
  </section>;
}
function Modal({ title, description, children, onClose, onSubmit, submitLabel = 'Salvar', busy = false, danger = false }) {
  return <div className="modal-backdrop" onMouseDown={(event) => event.target === event.currentTarget && onClose?.()}><section className="modal" role="dialog" aria-modal="true" aria-label={title}><h2>{title}</h2>{description && <p>{description}</p>}{children}{onSubmit && <div className="modal-actions"><Button onClick={onClose}>Cancelar</Button><Button tone={danger ? 'danger' : 'primary'} onClick={onSubmit} disabled={busy}>{busy ? 'Salvando…' : submitLabel}</Button></div>}</section></div>;
}
// Exportar Excel do mês: escolha do mês + download do .xlsx gerado no
// servidor (Resumo da equipe e uma aba por analista, dia a dia).
function ExportExcel({ notify, onBanner = false }) {
  const [month, setMonth] = useState(monthNow());
  const [busy, setBusy] = useState(false);
  async function download() {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) { notify('Escolha o mês para exportar.'); return; }
    setBusy(true);
    try {
      const response = await fetch(`/api/export/excel?month=${month}`, { credentials: 'include', headers: { Accept: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' } });
      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        throw new Error(data.message || `Falha ao exportar (${response.status}).`);
      }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `time-control-${month}.xlsx`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      notify('Excel do mês baixado.');
    } catch (error) { notify(error.message); } finally { setBusy(false); }
  }
  return <div className="export-excel">
    <div className="field">
      <label htmlFor={onBanner ? 'export-month-dashboard' : 'export-month-bank'}>Mês do Excel</label>
      <input id={onBanner ? 'export-month-dashboard' : 'export-month-bank'} type="month" lang="pt-BR" className="input" value={month} onChange={(event) => setMonth(event.target.value)} />
    </div>
    <Button tone="primary" onClick={download} disabled={busy}><FileSpreadsheet size={14} /> {busy ? 'Gerando…' : 'Exportar Excel'}</Button>
  </div>;
}

function Login({ csrf, setCsrf, databaseReady, databaseMessage, onLogin }) {
  const [username, setUsername] = useState(''); const [password, setPassword] = useState(''); const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  async function submit(event) {
    event.preventDefault(); setError(''); setBusy(true);
    try {
      const result = await api('/auth/login', { method: 'POST', csrf, body: { username, password } });
      setCsrf(result.csrfToken); window.__tcCsrf = result.csrfToken; onLogin(result.username);
    } catch (err) { setError(err.status === 503 ? 'O banco Neon ou a credencial do gerente ainda não estão configurados neste ambiente.' : err.message); }
    finally { setBusy(false); }
  }
  return <main className="login-page"><aside className="login-aside"><div className="brand"><span className="brand-mark">TC</span><span className="brand-name">Time Control</span></div><div className="login-copy"><h1>Horas claras.<br />Equipe em ritmo.</h1><p>Controle de ponto e banco de horas, com saldos atuais e marcações organizadas.</p></div><div className="login-foot">Acesso privado do gerente</div></aside><section className="login-form-area"><form className="login-form" onSubmit={submit}><div className="eyebrow">Área administrativa</div><h2>Acessar o Time Control</h2><p>Entre com as credenciais do gerente. Não há cadastro público.</p>{!databaseReady && <div className="notice info" role="status">{databaseMessage || 'Banco de dados ainda não configurado. O login ficará disponível quando PostgreSQL/Neon for conectado.'}</div>}<div className="field"><label htmlFor="username">Usuário</label><input className="input" autoComplete="username" id="username" value={username} onChange={(e) => setUsername(e.target.value)} required maxLength={120} /></div><div className="field"><label htmlFor="password">Senha</label><input className="input" type="password" autoComplete="current-password" id="password" value={password} onChange={(e) => setPassword(e.target.value)} required maxLength={1024} /></div>{error && <p className="field-error" role="alert">{error}</p>}<Button tone="primary" disabled={busy} style={{ width: '100%', marginTop: 6 }}>{busy ? 'Verificando…' : 'Entrar'}</Button></form></section></main>;
}

function App() {
  const [session, setSession] = useState('loading'); const [username, setUsername] = useState(''); const [csrf, setCsrf] = useState('');
  const [dbReady, setDbReady] = useState(true); const [dbMessage, setDbMessage] = useState(''); const [page, setPage] = useState('dashboard');
  const [collapsed, setCollapsed] = useState(localStorage.getItem('tc.sidebar') === 'collapsed'); const [mobileOpen, setMobileOpen] = useState(false);
  const [mode, setMode] = useState(localStorage.getItem('tc.mode') || 'light'); const [theme, setTheme] = useState(localStorage.getItem('tc.theme') || 'default');
  const [accentColor, setAccentColor] = useState(appearanceDefaults.accentColor); const [animations, setAnimations] = useState(true); const [snow, setSnow] = useState(false); const [decorationIntensity, setDecorationIntensity] = useState(appearanceDefaults.decorationIntensity);
  const [photoEnabled, setPhotoEnabled] = useState(appearanceDefaults.photoEnabled); const [photoOpacity, setPhotoOpacity] = useState(appearanceDefaults.photoOpacity); const [photoPlacement, setPhotoPlacement] = useState(appearanceDefaults.photoPlacement);
  const [toast, setToast] = useState(''); const [refresh, setRefresh] = useState(0); const [logoutBusy, setLogoutBusy] = useState(false);
  const [updateAvailable, setUpdateAvailable] = useState(false); const loadedVersionRef = useRef('');
  const notify = useCallback((message) => { setToast(message); window.clearTimeout(window.__tcToast); window.__tcToast = window.setTimeout(() => setToast(''), 3200); }, []);
  // Appearance antiga (sem foto) ganha os padrões seguros aqui.
  const applyAppearance = useCallback((appearance) => {
    const saved = normalizeAppearance(appearance);
    setMode(saved.colorMode); setTheme(saved.theme);
    setAccentColor(saved.accentColor); setAnimations(saved.animations);
    setSnow(saved.snow); setDecorationIntensity(saved.decorationIntensity);
    setPhotoEnabled(saved.photoEnabled); setPhotoOpacity(saved.photoOpacity); setPhotoPlacement(saved.photoPlacement);
  }, []);
  useEffect(() => {
    const root = document.documentElement;
    root.dataset.mode = mode; root.dataset.theme = theme; root.dataset.animations = animations ? 'on' : 'off';
    root.dataset.snow = snow && theme === 'christmas' && decorationIntensity > 0 ? 'on' : 'off';
    root.style.setProperty('--accent', accentColor);
    root.style.setProperty('--accent-soft', `color-mix(in srgb, ${accentColor}, transparent 88%)`);
    root.style.setProperty('--decoration-opacity', String(Math.max(0, Math.min(100, Number(decorationIntensity))) / 100));
    // Foto do tema como fundo geral (bem sutil, via CSS) quando escolhida.
    const photo = themePhotos[theme] || themePhotos.default;
    root.dataset.photoPlacement = photoEnabled && photoOpacity > 0 ? photoPlacement : 'off';
    root.style.setProperty('--theme-photo', `url("${photo.src}")`);
    root.style.setProperty('--photo-opacity', String(Math.max(0, Math.min(100, Number(photoOpacity))) / 100));
    localStorage.setItem('tc.mode', mode); localStorage.setItem('tc.theme', theme);
  }, [mode, theme, accentColor, animations, snow, decorationIntensity, photoEnabled, photoOpacity, photoPlacement]);
  useEffect(() => { localStorage.setItem('tc.sidebar', collapsed ? 'collapsed' : 'expanded'); }, [collapsed]);
  // Aviso de atualização: guarda a versão que estava no ar quando a página
  // carregou e confere a cada minuto (e ao voltar para a aba) se o servidor
  // já tem outra implantação. Quando muda, mostra o aviso no topo; clicar
  // nele recarrega a página, como apertar F5.
  useEffect(() => {
    if (session !== 'authenticated') return undefined;
    let live = true;
    const check = async () => {
      try {
        const data = await api('/version');
        if (!live || !data?.version) return;
        if (!loadedVersionRef.current) { loadedVersionRef.current = data.version; return; }
        if (isNewVersionAvailable(loadedVersionRef.current, data.version)) setUpdateAvailable(true);
      } catch { /* sem versão não há aviso; a próxima verificação tenta de novo */ }
    };
    check();
    const timer = window.setInterval(check, 60000);
    window.addEventListener('focus', check);
    document.addEventListener('visibilitychange', check);
    return () => { live = false; window.clearInterval(timer); window.removeEventListener('focus', check); document.removeEventListener('visibilitychange', check); };
  }, [session]);
  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const token = await api('/auth/csrf'); if (!live) return; setCsrf(token.token); window.__tcCsrf = token.token;
        const me = await api('/me');
        let appearance = null;
        try { appearance = (await api('/settings')).appearance; } catch { /* a sessão ainda pode ser usada se as preferências estiverem indisponíveis */ }
        if (live) {
          setUsername(me.username || 'Gerente');
          if (appearance) applyAppearance(appearance);
          setSession('authenticated');
        }
      } catch (error) {
        if (!live) return;
        if (error.status === 503) { setDbReady(false); setDbMessage(error.code === 'database_not_configured' ? 'Preview ativo sem DATABASE_URL. Configure o Neon para habilitar persistência e login.' : 'Não foi possível conectar ao banco. Confira DATABASE_URL e o status do Neon.'); setSession('logged_out'); }
        else if (error.status === 401) setSession('logged_out');
        else { setDbReady(false); setDbMessage(error.message); setSession('logged_out'); }
      }
    })(); return () => { live = false; };
  }, []);
  async function logout() {
    setLogoutBusy(true); try { await api('/auth/logout', { method: 'POST', csrf }); } catch (error) { notify(error.message); }
    setSession('logged_out'); setUsername(''); setLogoutBusy(false);
  }
  if (session === 'loading') return <div className="loading">Carregando sessão…</div>;
  if (session === 'logged_out') return <Login csrf={csrf} setCsrf={setCsrf} databaseReady={dbReady} databaseMessage={dbMessage} onLogin={async (name) => {
    setUsername(name); setDbReady(true); setPage('dashboard');
    // Login novo (sem sessão anterior) também carrega a aparência salva —
    // tema, foto e intensidade — em vez de ficar no padrão do navegador.
    try { const appearance = (await api('/settings')).appearance; if (appearance) applyAppearance(appearance); } catch { /* segue com o visual atual */ }
    setSession('authenticated');
  }} />;
  const navItem = defaultNav.find((item) => item.id === page) || defaultNav[0];
  return <><div className={`mobile-overlay ${mobileOpen ? 'show' : ''}`} onClick={() => setMobileOpen(false)} /><div className={`tc-shell ${collapsed ? 'collapsed' : ''}`}><aside className={`sidebar ${mobileOpen ? 'mobile-open' : ''}`}><div className="brand"><span className="brand-mark">TC</span>{!collapsed && <span className="brand-name">Time Control</span>}</div><div className="nav-label">Gestão da equipe</div><nav className="nav-list" aria-label="Navegação principal">{defaultNav.map((item) => { const Icon = item.icon; return <button key={item.id} className={`nav-item ${page === item.id ? 'active' : ''}`} onClick={() => { setPage(item.id); setMobileOpen(false); }} title={collapsed ? item.label : undefined}><Icon size={17} strokeWidth={1.8} />{!collapsed && <span>{item.label}</span>}</button>; })}</nav><div className="sidebar-bottom"><button className="nav-item" onClick={logout} disabled={logoutBusy} title={collapsed ? 'Sair' : undefined}><LogOut size={17} />{!collapsed && <span>{logoutBusy ? 'Saindo…' : 'Sair'}</span>}</button><button className="collapse-button" onClick={() => setCollapsed((value) => !value)} aria-label={collapsed ? 'Expandir menu' : 'Recolher menu'}>{collapsed ? <PanelLeftOpen size={16} /> : <PanelLeftClose size={16} />}</button></div></aside><section className="main">{updateAvailable && <button type="button" className="update-banner" onClick={() => window.location.reload()}><RefreshCw size={15} /> Nova atualização disponível — clique aqui para atualizar</button>}<header className="topbar"><div style={{ display: 'flex', alignItems: 'center', gap: 12 }}><IconButton title="Abrir menu" className="mobile-menu" onClick={() => setMobileOpen(true)}><Menu size={17} /></IconButton><div><div className="top-title">{navItem.label}</div><div className="top-subtitle">Gestão do ponto e do banco de horas</div></div></div><div className="top-actions"><IconButton title={mode === 'light' ? 'Ativar modo escuro' : 'Ativar modo claro'} onClick={() => setMode(mode === 'light' ? 'dark' : 'light')}>{mode === 'light' ? <Moon size={16} /> : <Sun size={16} />}</IconButton><div className="user-chip"><div className="avatar">{(username || 'G').slice(0, 1).toUpperCase()}</div><span className="user-label" style={{ fontSize: 12 }}>{username}</span></div></div></header><main className="page"><PageContent page={page} notify={notify} refresh={refresh} setRefresh={setRefresh} mode={mode} setMode={setMode} theme={theme} setTheme={setTheme} accentColor={accentColor} setAccentColor={setAccentColor} animations={animations} setAnimations={setAnimations} snow={snow} setSnow={setSnow} decorationIntensity={decorationIntensity} setDecorationIntensity={setDecorationIntensity} photoEnabled={photoEnabled} setPhotoEnabled={setPhotoEnabled} photoOpacity={photoOpacity} setPhotoOpacity={setPhotoOpacity} photoPlacement={photoPlacement} setPhotoPlacement={setPhotoPlacement} /></main></section></div>{toast && <div role="status" style={{ position: 'fixed', bottom: 22, right: 22, zIndex: 30, background: 'var(--ink)', color: 'var(--surface)', borderRadius: 9, padding: '12px 16px', fontSize: 12, boxShadow: 'var(--shadow)' }}>{toast}</div>}</>;
}

function PageContent(props) {
  if (props.page === 'dashboard') return <Dashboard {...props} />;
  if (props.page === 'analysts') return <Analysts {...props} />;
  if (props.page === 'bank') return <Bank {...props} />;
  if (props.page === 'schedule') return <Shifts {...props} />;
  if (props.page === 'personalization') return <Personalization {...props} />;
  if (props.page === 'settings') return <SettingsPage {...props} />;
  if (props.page === 'attendance') return <Attendance {...props} />;
  return <Dashboard {...props} />;
}

function Dashboard({ notify, refresh, theme, photoEnabled, photoOpacity }) {
  const [analysts, setAnalysts] = useState([]); const [summary, setSummary] = useState({ overtimeMinutes: 0, lateMinutes: 0 }); const [attendance, setAttendance] = useState([]); const [error, setError] = useState(''); const [busy, setBusy] = useState(true);
  useEffect(() => { let live = true; setBusy(true); const month = monthNow(); Promise.all([api('/analysts'), api(`/attendance?date=${today()}`), api(`/dashboard/summary?month=${month}`)]).then(([a, t, sm]) => { if (live) { setAnalysts(a); setAttendance(t); setSummary(sm); setError(''); } }).catch((err) => { if (live) setError(err.message); }).finally(() => live && setBusy(false)); return () => { live = false; }; }, [refresh]);
  const stats = useMemo(() => { const positives = analysts.reduce((sum, a) => sum + Math.max(0, Number(a.balanceMinutes)), 0); const negatives = analysts.reduce((sum, a) => sum + Math.min(0, Number(a.balanceMinutes)), 0); return { positives, negatives, extras: Number(summary.overtimeMinutes || 0), lates: Number(summary.lateMinutes || 0) }; }, [analysts, summary]);
  const currentMinute = Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date()).replace(':', ''));
  function statusFor(row) { if (row.is_day_off) return 'Folga'; if (!row.shift_snapshot) return 'Sem escala'; if (!row.entry_time) return currentMinute > Number(row.shift_snapshot.startTime.replace(':', '')) ? 'Registro pendente' : 'Aguardando entrada'; if (row.status === 'complete') return 'Finalizado'; const activeBreak = (row.breaks || []).find((item) => item.startTime && item.endTime && Number(item.startTime.replace(':', '')) <= currentMinute && Number(item.endTime.replace(':', '')) >= currentMinute); return activeBreak ? (activeBreak.key === 'lunch' ? 'Almoço' : 'Intervalo') : 'Trabalhando'; }
  const headingActions = <div className="heading-actions"><ExportExcel notify={notify} onBanner /><Button className="btn theme-banner-button" onClick={() => window.location.reload()}><RefreshCw size={14} /> Atualizar</Button></div>;
  const heading = isThemePhotoVisible({ photoEnabled, photoOpacity })
    ? <ThemeBanner theme={theme} photoEnabled={photoEnabled} photoOpacity={photoOpacity} eyebrow={`Visão geral · tema ${themeLabels[theme]}`} title="Equipe em foco" subtitle="Acompanhe as marcações e os saldos atuais da equipe.">{headingActions}</ThemeBanner>
    : <PageHeading eyebrow="Visão geral" title="Equipe em foco" subtitle="Acompanhe as marcações e os saldos atuais da equipe.">{headingActions}</PageHeading>;
  return <>{heading}{error && <div className="notice">{error}</div>}<div className="stat-grid"><Stat label="Analistas cadastrados" value={busy ? '—' : analysts.length} note="Pessoas ativas" /><Stat label="Trabalhando agora" value={busy ? '—' : attendance.filter((row) => statusFor(row) === 'Trabalhando').length} note="Com marcação aberta" /><Stat label="Saldo positivo atual" value={minutesLabel(stats.positives)} note="Total dos saldos positivos" /><Stat label="Saldo negativo atual" value={minutesLabel(stats.negatives)} note="Total dos saldos negativos" /><Stat label="Horas extras no mês" value={minutesLabel(stats.extras)} note="Do ponto, descontado o que já foi zerado no banco" /><Stat label="Atrasos no mês" value={minutesLabel(stats.lates)} note="Do ponto, descontado o que já foi zerado no banco" /></div><div className="content-grid"><section className="surface section-card"><div className="section-title"><div><h2>Situação de hoje</h2><p>{prettyDate(today())} · estado calculado a partir das marcações</p></div><Clock3 size={17} color="var(--accent)" /></div>{busy ? <div className="loading">Consultando registros…</div> : attendance.length ? <div className="table-wrap"><table className="data-table"><thead><tr><th>Analista</th><th>Escala</th><th>Entrada</th><th>Situação</th><th>Saldo do dia</th></tr></thead><tbody>{attendance.map((row) => <tr key={row.analyst_id}><td><Person name={row.name} /></td><td className="text-muted">{row.is_day_off ? 'Folga' : shiftLabel(row.shift_snapshot)}</td><td className="number">{clock(row.entry_time) || '—'}</td><td><Badge tone={statusFor(row) === 'Registro pendente' ? 'warn' : statusFor(row) === 'Trabalhando' || statusFor(row) === 'Folga' ? 'ok' : ''}>{statusFor(row)}</Badge></td><td className="number">{row.daily_balance_minutes == null ? '—' : minutesLabel(row.daily_balance_minutes)}</td></tr>)}</tbody></table></div> : <div className="empty"><strong>Nenhum analista cadastrado</strong>Cadastre a equipe para começar a acompanhar a rotina.</div>}</section><section className="surface section-card"><div className="section-title"><div><h2>Banco por analista</h2><p>Saldo atual de cada pessoa</p></div><BarChart3 size={17} color="var(--accent)" /></div>{analysts.length ? <div className="table-wrap"><table className="data-table" style={{ minWidth: 0 }}><thead><tr><th>Analista</th><th style={{ textAlign: 'right' }}>Saldo</th></tr></thead><tbody>{analysts.map((a) => <tr key={a.id}><td><Person name={a.name} initials={a.initials} /></td><td className={`number ${a.balanceMinutes < 0 ? 'negative' : ''}`} style={{ textAlign: 'right' }}>{minutesLabel(a.balanceMinutes)}</td></tr>)}</tbody></table></div> : <div className="empty">Os saldos aparecem aqui conforme os pontos forem registrados.</div>}</section></div></>;
}

function Analysts({ notify, refresh, setRefresh }) {
  const [rows, setRows] = useState([]); const [error, setError] = useState(''); const [modal, setModal] = useState(null); const [name, setName] = useState(''); const [busy, setBusy] = useState(false);
  const load = useCallback(() => api('/analysts').then(setRows).catch((e) => setError(e.message)), []);
  useEffect(() => { load(); }, [load, refresh]);
  function openAdd() { setName(''); setModal({ type: 'add' }); }
  function openEdit(row) { setName(row.name); setModal({ type: 'edit', row }); }
  async function save() { if (!name.trim()) return; setBusy(true); try { if (modal.type === 'add') await api('/analysts', { method: 'POST', csrf: window.__tcCsrf, body: { name: name.trim() } }); else await api(`/analysts/${modal.row.id}`, { method: 'PATCH', csrf: window.__tcCsrf, body: { name: name.trim() } }); setModal(null); notify(modal.type === 'add' ? 'Analista adicionado.' : 'Nome atualizado.'); setRefresh((v) => v + 1); } catch (e) { notify(e.message); } finally { setBusy(false); } }
  async function archive() { setBusy(true); try { await api(`/analysts/${modal.row.id}`, { method: 'DELETE', csrf: window.__tcCsrf }); setModal(null); notify('Analista arquivado.'); setRefresh((v) => v + 1); } catch (e) { notify(e.message); } finally { setBusy(false); } }
  return <><PageHeading eyebrow="Pessoas" title="Analistas" subtitle="Cadastre os nomes da equipe e consulte o saldo atual de cada pessoa."><Button tone="primary" onClick={openAdd}><Plus size={15} /> Adicionar analista</Button></PageHeading>{error && <div className="notice">{error}</div>}<section className="surface section-card"><div className="section-title"><div><h2>Equipe cadastrada</h2><p>{rows.length} analista{rows.length === 1 ? '' : 's'} ativo{rows.length === 1 ? '' : 's'}</p></div><Users size={17} color="var(--accent)" /></div>{rows.length ? <div className="table-wrap"><table className="data-table"><thead><tr><th>Analista</th><th>Saldo bancário</th><th>Cadastrado em</th><th style={{ textAlign: 'right' }}>Ações</th></tr></thead><tbody>{rows.map((row) => <tr key={row.id}><td><Person name={row.name} initials={row.initials} /></td><td className={`number ${row.balanceMinutes < 0 ? 'negative' : ''}`}>{minutesLabel(row.balanceMinutes)}</td><td className="text-muted">{prettyDate(String(row.created_at).slice(0, 10))}</td><td><div className="row-actions"><Button size="small" onClick={() => openEdit(row)}>Editar</Button><Button size="small" tone="danger" onClick={() => setModal({ type: 'delete', row })}>Excluir</Button></div></td></tr>)}</tbody></table></div> : <div className="empty"><strong>Cadastre o primeiro analista</strong>Os nomes são inseridos pelo gerente e não são contas de acesso.<br /><Button tone="primary" size="small" onClick={openAdd} style={{ marginTop: 13 }}><Plus size={13} /> Adicionar</Button></div>}</section>{modal?.type === 'add' || modal?.type === 'edit' ? <Modal title={modal.type === 'add' ? 'Adicionar analista' : 'Editar nome'} description="O cadastro contém apenas o nome do analista." onClose={() => setModal(null)} onSubmit={save} busy={busy}><div className="field"><label htmlFor="analyst-name">Nome</label><input id="analyst-name" autoFocus className="input" maxLength={120} value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && save()} /></div></Modal> : null}{modal?.type === 'delete' && <Modal title="Arquivar analista?" description={`O acesso da pessoa será removido da lista ativa. Os registros de ponto e o saldo atual de ${modal.row.name} serão mantidos.`} onClose={() => setModal(null)} onSubmit={archive} busy={busy} submitLabel="Confirmar exclusão" danger />}</>;
}

function Attendance({ notify, setRefresh }) {
  const [date, setDate] = useState(today());
  const [rows, setRows] = useState([]);
  const [shifts, setShifts] = useState([]);
  const [drafts, setDrafts] = useState({});
  const [saveStates, setSaveStates] = useState({});
  const [scheduleStates, setScheduleStates] = useState({});
  const [error, setError] = useState('');
  const dateRef = useRef(date); dateRef.current = date;
  const rowsRef = useRef(rows); rowsRef.current = rows;
  const shiftsRef = useRef(shifts); shiftsRef.current = shifts;
  const draftsRef = useRef(drafts); draftsRef.current = drafts;
  const mountedRef = useRef(false);
  const latestVersionRef = useRef(new Map());
  const scheduleVersionRef = useRef(new Map());
  const draftStorageKey = (forDate) => `time-control-attendance-drafts:${forDate}`;

  function readCachedDrafts(forDate) {
    try { return JSON.parse(sessionStorage.getItem(draftStorageKey(forDate)) || '{}'); }
    catch { return {}; }
  }
  function storeCachedDraft(forDate, analystId, draft) {
    try {
      const cached = readCachedDrafts(forDate);
      cached[analystId] = draft;
      sessionStorage.setItem(draftStorageKey(forDate), JSON.stringify(cached));
    } catch { /* O armazenamento de sessão pode estar indisponível. */ }
  }
  function clearCachedDraft(forDate, analystId) {
    try {
      const cached = readCachedDrafts(forDate);
      delete cached[analystId];
      if (Object.keys(cached).length) sessionStorage.setItem(draftStorageKey(forDate), JSON.stringify(cached));
      else sessionStorage.removeItem(draftStorageKey(forDate));
    } catch { /* O registro já foi salvo no banco. */ }
  }
  function makePayload(row, draft, forDate, templates) {
    if (!row || !draft?.shiftTemplateId) return null;
    // Ponto já gravado mantém os intervalos da cópia histórica daquele dia.
    const shift = (row.attendance_id && String(row.shift_snapshot?.id) === String(draft.shiftTemplateId) ? row.shift_snapshot : null)
      || templates.find((item) => String(item.id) === String(draft.shiftTemplateId)) || row.shift_snapshot;
    if (!shift) return null;
    return {
      date: forDate,
      analystId: row.analyst_id,
      body: {
        shiftTemplateId: Number(draft.shiftTemplateId),
        entryTime: draft.entryTime || null,
        exitTime: draft.exitTime || null,
        breaks: attendanceBreakPayload(shift.breaks || [], draft.breaks),
      },
    };
  }
  function queueAttendanceSave(row, draft, forDate = dateRef.current, templates = shiftsRef.current, { immediate = false } = {}) {
    const payload = makePayload(row, draft, forDate, templates);
    if (!payload || !autosaverRef.current) return;
    const key = `${forDate}:${row.analyst_id}`;
    const version = autosaverRef.current.schedule(key, payload);
    latestVersionRef.current.set(key, version);
    // Previstos salvam na hora, sem esperar o debounce das digitações.
    if (immediate) autosaverRef.current.flush(key);
  }
  const autosaverRef = useRef(null);
  if (!autosaverRef.current) {
    autosaverRef.current = createAttendanceAutosaver({
      delayMs: 650,
      save: async (key, payload, version) => {
        const result = await api(`/attendance/${payload.analystId}/${payload.date}`, {
          method: 'PUT', csrf: window.__tcCsrf, headers: { 'Idempotency-Key': crypto.randomUUID() }, body: payload.body,
        });
        if (latestVersionRef.current.get(key) === version) clearCachedDraft(payload.date, payload.analystId);
        if (mountedRef.current && dateRef.current === payload.date) {
          setRows((current) => current.map((row) => row.analyst_id === payload.analystId
            ? { ...row, ...result, attendance_id: result.id, shift_template_id: result.shift_template_id, is_day_off: false }
            : row));
        }
        if (mountedRef.current) setRefresh?.((value) => value + 1);
      },
      onState: (key, status, version, payload, saveError) => {
        if (status === 'waiting') latestVersionRef.current.set(key, version);
        if (latestVersionRef.current.get(key) !== version || !mountedRef.current) return;
        setSaveStates((current) => ({ ...current, [payload.analystId]: { status, message: saveError?.message || '', httpStatus: saveError?.status } }));
      },
    });
  }

  const load = useCallback(async () => {
    const requestedDate = date;
    setError('');
    try {
      const [data, templates] = await Promise.all([api(`/attendance?date=${requestedDate}`), api('/shifts')]);
      if (dateRef.current !== requestedDate) return;
      const cached = readCachedDrafts(requestedDate);
      const nextDrafts = Object.fromEntries(data.map((row) => [row.analyst_id, attendanceDraftFromRecord(row, templates, cached[row.analyst_id] || {})]));
      rowsRef.current = data; shiftsRef.current = templates; draftsRef.current = nextDrafts;
      setRows(data); setShifts(templates); setDrafts(nextDrafts); setSaveStates({}); setScheduleStates({});
      for (const [analystId, cachedDraft] of Object.entries(cached)) {
        if (!cachedDraft) continue;
        const row = data.find((item) => item.analyst_id === analystId);
        // Rascunho em cache não ressuscita ponto em dia de folga.
        if (row?.is_day_off) clearCachedDraft(requestedDate, analystId);
        else if (row) queueAttendanceSave(row, nextDrafts[analystId], requestedDate, templates);
      }
      // Quem já tinha escala atribuída e estava só com os previstos na tela
      // (o antigo "Previstos, ainda não salvos") agora grava sozinho ao abrir
      // o ponto — hoje e dias passados; data futura não lança ponto/saldo.
      for (const row of scheduledRowsToAutoSave(data, nextDrafts, cached, requestedDate, today())) {
        storeCachedDraft(requestedDate, row.analyst_id, nextDrafts[row.analyst_id]);
        queueAttendanceSave(row, nextDrafts[row.analyst_id], requestedDate, templates, { immediate: true });
      }
    } catch (loadError) {
      if (dateRef.current === requestedDate) setError(loadError.message);
    }
  }, [date]);

  useEffect(() => { mountedRef.current = true; load(); return () => { mountedRef.current = false; autosaverRef.current?.flushAll(); }; }, [load]);

  function change(id, key, value, breakKey, field) {
    const previous = draftsRef.current[id] || { breaks: {} };
    const nextDraft = { ...previous, scheduledFill: false, breaks: { ...(previous.breaks || {}) } };
    if (breakKey) nextDraft.breaks[breakKey] = { ...(nextDraft.breaks[breakKey] || {}), [field]: value, ...(field === 'skipped' && value ? { startTime: '', endTime: '' } : {}), ...(field !== 'skipped' ? { skipped: false } : {}) };
    else nextDraft[key] = value;
    const next = { ...draftsRef.current, [id]: nextDraft };
    draftsRef.current = next; setDrafts(next);
    setSaveStates((current) => { const updated = { ...current }; delete updated[id]; return updated; });
    storeCachedDraft(dateRef.current, id, nextDraft);
    const row = rowsRef.current.find((item) => item.analyst_id === id);
    queueAttendanceSave(row, nextDraft, dateRef.current, shiftsRef.current);
  }

  async function saveSchedule(row, shift) {
    const selectedDate = dateRef.current;
    const key = `${selectedDate}:${row.analyst_id}`;
    const version = (scheduleVersionRef.current.get(key) || 0) + 1;
    scheduleVersionRef.current.set(key, version);
    setScheduleStates((current) => ({ ...current, [row.analyst_id]: 'saving' }));
    try {
      const result = await api('/schedule', { method: 'PUT', csrf: window.__tcCsrf, body: { analystId: row.analyst_id, date: selectedDate, shiftTemplateId: Number(shift.id), isDayOff: false } });
      if (scheduleVersionRef.current.get(key) !== version || dateRef.current !== selectedDate) return;
      setRows((current) => current.map((item) => item.analyst_id === row.analyst_id ? { ...item, ...result } : item));
      setScheduleStates((current) => ({ ...current, [row.analyst_id]: 'saved' }));
      setRefresh?.((value) => value + 1);
    } catch (scheduleError) {
      if (scheduleVersionRef.current.get(key) === version && dateRef.current === selectedDate) {
        setScheduleStates((current) => ({ ...current, [row.analyst_id]: 'error' }));
        notify(`A escala não foi salva: ${scheduleError.message}`);
      }
    }
  }

  async function chooseDayOff(row) {
    const selectedDate = dateRef.current;
    const key = `${selectedDate}:${row.analyst_id}`;
    const version = (scheduleVersionRef.current.get(key) || 0) + 1;
    scheduleVersionRef.current.set(key, version);
    // Cancela/espera salvamento de ponto pendente para a folga valer por último.
    await autosaverRef.current?.cancel(key);
    clearCachedDraft(selectedDate, row.analyst_id);
    const nextDraft = { shiftTemplateId: '', entryTime: '', exitTime: '', breaks: {}, dayOff: true };
    const next = { ...draftsRef.current, [row.analyst_id]: nextDraft };
    draftsRef.current = next; setDrafts(next);
    setRows((current) => current.map((item) => item.analyst_id === row.analyst_id
      ? { ...item, is_day_off: true, shift_template_id: null, shift_snapshot: null, attendance_id: null, entry_time: null, exit_time: null, breaks: [], status: null, minutes_worked: null, daily_balance_minutes: null }
      : item));
    setSaveStates((current) => { const updated = { ...current }; delete updated[row.analyst_id]; return updated; });
    setScheduleStates((current) => ({ ...current, [row.analyst_id]: 'saving' }));
    try {
      await api('/schedule', { method: 'PUT', csrf: window.__tcCsrf, body: { analystId: row.analyst_id, date: selectedDate, shiftTemplateId: null, isDayOff: true } });
      if (scheduleVersionRef.current.get(key) !== version || dateRef.current !== selectedDate) return;
      setScheduleStates((current) => ({ ...current, [row.analyst_id]: 'saved' }));
      notify(`Folga marcada para ${row.name} — sem lançamento no banco de horas.`);
      setRefresh?.((value) => value + 1);
    } catch (scheduleError) {
      if (scheduleVersionRef.current.get(key) === version && dateRef.current === selectedDate) {
        setScheduleStates((current) => ({ ...current, [row.analyst_id]: 'error' }));
        notify(`A folga não foi salva: ${scheduleError.message}`);
        void load();
      }
    }
  }

  function chooseShift(row, value) {
    if (value === 'off') { void chooseDayOff(row); return; }
    const shift = shiftsRef.current.find((item) => String(item.id) === value);
    if (!shift) return;
    // Saindo da folga para uma escala: volta ao fluxo normal na hora.
    if (row.is_day_off) setRows((current) => current.map((item) => item.analyst_id === row.analyst_id ? { ...item, is_day_off: false } : item));
    const previous = draftsRef.current[row.analyst_id] || {};
    const hasPendingMark = Boolean(readCachedDrafts(dateRef.current)[row.analyst_id]);
    const nextDraft = draftAfterShiftChange(previous, shift);
    const next = { ...draftsRef.current, [row.analyst_id]: nextDraft };
    draftsRef.current = next; setDrafts(next);
    setSaveStates((current) => { const updated = { ...current }; delete updated[row.analyst_id]; return updated; });
    setScheduleStates((current) => { const updated = { ...current }; delete updated[row.analyst_id]; return updated; });
    // Escolher a escala já salva os horários previstos e o saldo entra no
    // banco (o PUT do ponto também grava a atribuição da escala). Só em data
    // futura sem ponto gravado é que fica apenas a atribuição, para não
    // lançar ponto/saldo de um dia que ainda não aconteceu.
    if (row.attendance_id || hasPendingMark || shouldAutoSaveScheduled(dateRef.current, today())) {
      storeCachedDraft(dateRef.current, row.analyst_id, nextDraft);
      queueAttendanceSave(row, nextDraft, dateRef.current, shiftsRef.current, { immediate: true });
    } else void saveSchedule(row, shift);
  }

  function applyScheduled(row) {
    const shift = shiftsRef.current.find((item) => String(item.id) === String(draftsRef.current[row.analyst_id]?.shiftTemplateId)) || row.shift_snapshot;
    if (!shift) return;
    const previous = draftsRef.current[row.analyst_id] || {};
    const nextDraft = { ...previous, ...scheduledDraft(shift), scheduledFill: false };
    const next = { ...draftsRef.current, [row.analyst_id]: nextDraft };
    draftsRef.current = next; setDrafts(next);
    setSaveStates((current) => { const updated = { ...current }; delete updated[row.analyst_id]; return updated; });
    storeCachedDraft(dateRef.current, row.analyst_id, nextDraft);
    queueAttendanceSave(rowsRef.current.find((item) => item.analyst_id === row.analyst_id) || row, nextDraft, dateRef.current, shiftsRef.current, { immediate: true });
  }

  const displayRows = rows.map((row) => {
    const selected = shifts.find((item) => String(item.id) === String(drafts[row.analyst_id]?.shiftTemplateId));
    return { ...row, shift_snapshot: row.attendance_id ? row.shift_snapshot : (selected || row.shift_snapshot) };
  });

  return <><PageHeading eyebrow="Registro diário" title="Controle de ponto" subtitle="Os horários são salvos automaticamente; o saldo atualizado vai para o banco de horas."><div className="field" style={{ minWidth: 150 }}><label htmlFor="attendance-date">Data</label><input id="attendance-date" type="date" className="input" value={date} onChange={(event) => { autosaverRef.current?.flushAll(); setDate(event.target.value); }} /></div></PageHeading>{error && <div className="notice">{error}</div>}<section className="surface section-card"><div className="section-title"><div><h2>Marcações · {prettyDate(date)}</h2><p>Ao apagar um horário, a correção também atualiza o banco de horas.</p></div></div>{rows.length ? <div className="table-wrap"><table className="data-table" style={{ minWidth: 1120 }}><thead><tr><th>Analista</th><th>Escala</th><th>Entrada</th><th>Almoço · saída</th><th>Almoço · retorno</th><th>Saída</th><th>Trabalhado</th><th>Saldo</th><th>Registro</th><th>Salvamento</th></tr></thead><tbody>{displayRows.map((row) => {
    const draft = drafts[row.analyst_id]; const shift = row.shift_snapshot; const plan = shift?.breaks || [];
    const br = (key) => draft?.breaks?.[key] || {}; const hasLunch = plan.some((item) => item.key === 'lunch'); const isDayOff = Boolean(row.is_day_off); const inputDisabled = !shift || isDayOff;
    const saveState = saveStates[row.analyst_id]; const scheduleState = scheduleStates[row.analyst_id];
    const statusText = isDayOff ? (scheduleState === 'saving' ? 'Salvando folga…' : scheduleState === 'error' ? 'Falha ao salvar folga' : 'Folga — sem lançamento no banco') : saveState?.status === 'waiting' ? 'Salvando em instantes…' : saveState?.status === 'saving' ? 'Salvando…' : saveState?.status === 'saved' ? 'Salvo automaticamente' : saveState?.status === 'error' ? (saveState.httpStatus === 422 ? saveState.message : 'Falha ao salvar') : draft?.scheduledFill && !saveState && scheduleState !== 'error' ? (shouldAutoSaveScheduled(date, today()) ? 'Salvando previstos…' : 'Escala atribuída — salva no dia') : scheduleState === 'saving' ? 'Salvando escala…' : scheduleState === 'saved' ? 'Escala salva' : scheduleState === 'error' ? 'Falha ao salvar escala' : 'Altere um horário para atualizar';
    const retryKey = `${date}:${row.analyst_id}`;
    return <tr key={row.analyst_id}><td><Person name={row.name} /></td><td><select aria-label={`Escala de ${row.name}`} className="select table-input" value={isDayOff ? 'off' : draft?.shiftTemplateId || ''} disabled={scheduleState === 'saving'} onChange={(event) => chooseShift(row, event.target.value)}><option value="" disabled={Boolean(draft?.shiftTemplateId) || isDayOff}>Selecione escala</option><option value="off">Folga</option>{shifts.map((item) => <option value={item.id} key={item.id} disabled={item.active === false}>{item.name}{item.active === false ? ' · inativa' : ''} · {item.startTime}–{item.endTime}</option>)}</select></td><td><input type="time" className="input table-input" disabled={inputDisabled} value={draft?.entryTime || ''} onChange={(event) => change(row.analyst_id, 'entryTime', event.target.value)} />{shift && !draft?.entryTime && <div className="time-hint">previsto {shift.startTime}</div>}</td><td><input type="time" className="input table-input" disabled={inputDisabled || !hasLunch} value={br('lunch').startTime || ''} onChange={(event) => change(row.analyst_id, '', event.target.value, 'lunch', 'startTime')} />{hasLunch && !br('lunch').startTime && plannedLunch(shift) && <div className="time-hint">previsto {plannedLunch(shift).startTime}</div>}</td><td><input type="time" className="input table-input" disabled={inputDisabled || !hasLunch} value={br('lunch').endTime || ''} onChange={(event) => change(row.analyst_id, '', event.target.value, 'lunch', 'endTime')} />{hasLunch && !br('lunch').endTime && plannedLunch(shift) && <div className="time-hint">previsto {plannedLunch(shift).endTime}</div>}</td><td><input type="time" className="input table-input" disabled={inputDisabled} value={draft?.exitTime || ''} onChange={(event) => change(row.analyst_id, 'exitTime', event.target.value)} />{shift && !draft?.exitTime && <div className="time-hint">previsto {shift.endTime}</div>}</td><td className="number">{row.minutes_worked == null ? '—' : minutesLabel(row.minutes_worked)}</td><td className="number">{row.daily_balance_minutes == null ? '—' : minutesLabel(row.daily_balance_minutes)}</td><td><Badge tone={isDayOff || row.status === 'complete' ? 'ok' : 'warn'}>{isDayOff ? 'Folga' : row.status === 'complete' ? 'Completo' : 'Pendente'}</Badge></td><td><div className={`autosave-status ${saveState?.status === 'error' || scheduleState === 'error' ? 'error' : ''}`} role="status">{statusText}{saveState?.status === 'error' && saveState.httpStatus !== 422 && <button className="autosave-retry" onClick={() => autosaverRef.current?.retry(retryKey)}>Tentar novamente</button>}{!isDayOff && shift && !draft?.entryTime && !draft?.exitTime && shouldAutoSaveScheduled(date, today()) && <button className="autosave-retry" onClick={() => applyScheduled(row)}>Usar horários previstos</button>}{scheduleState === 'error' && <button className="autosave-retry" onClick={() => { if (isDayOff) { void chooseDayOff(row); return; } const selected = shiftsRef.current.find((item) => String(item.id) === String(draftsRef.current[row.analyst_id]?.shiftTemplateId)); if (selected) void saveSchedule(row, selected); }}>Tentar novamente</button>}</div></td></tr>;
  })}</tbody></table></div> : <div className="empty"><strong>Nenhum analista ativo para esta data</strong>Cadastre pessoas para começar a registrar ponto.</div>}<div className="notice info" style={{ marginTop: 14 }}>Ao escolher a escala, entrada, almoço e saída previstos são salvos automaticamente e o saldo já entra no banco de horas. Alterou algum horário? Salva sozinho e o banco é recalculado pela diferença — apagar uma marcação também compensa o efeito anterior. Em datas futuras a escala fica só atribuída: o ponto é lançado quando o dia chegar, ao abrir esta tela. <strong>Folga</strong> é só marcação do dia: não lança horário nem mexe no banco — o desconto continua sendo o botão “Tirar 1 dia de folga” no Banco de horas. Trocar um ponto já lançado para Folga remove aquele dia e compensa o saldo dele.</div></section></>;
}

function Bank({ notify, refresh }) {
  const [analysts, setAnalysts] = useState([]); const [analystId, setAnalystId] = useState(''); const [data, setData] = useState(null); const [summary, setSummary] = useState(null); const [error, setError] = useState(''); const [modal, setModal] = useState(''); const [form, setForm] = useState({ minutes: 60, days: 1 }); const [busy, setBusy] = useState(false);
  useEffect(() => { api('/analysts').then((list) => { setAnalysts(list); if (list.length && !analystId) setAnalystId(list[0].id); }).catch((e) => setError(e.message)); }, []);
  const load = useCallback(() => { if (analystId) { api(`/bank?analystId=${analystId}`).then((d) => { setData(d); setError(''); }).catch((e) => setError(e.message)); api(`/dashboard/summary?month=${monthNow()}&analystId=${analystId}`).then(setSummary).catch(() => setSummary(null)); } }, [analystId, refresh]);
  useEffect(() => { load(); }, [load]);
  async function submit() {
    const operation = modal;
    if ((operation === 'add' || operation === 'remove') && (!Number.isInteger(Number(form.minutes)) || Number(form.minutes) < 1 || Number(form.minutes) > 100000)) {
      notify('Informe uma quantidade inteira entre 1 e 100.000 minutos.'); return;
    }
    setBusy(true);
    try {
      const url = operation === 'deduct' ? `/bank/${analystId}/deduct-days` : operation === 'leaveDay' ? `/bank/${analystId}/leave-day` : `/bank/${analystId}/adjustments`;
      const minutes = Number(form.minutes) * (operation === 'remove' ? -1 : 1);
      const body = operation === 'deduct' ? { days: Number(form.days) } : operation === 'leaveDay' ? {} : { minutes };
      const result = await api(url, { method: 'POST', csrf: window.__tcCsrf, headers: { 'Idempotency-Key': crypto.randomUUID() }, body });
      setModal(''); setForm({ minutes: 60, days: 1 });
      notify(operation === 'deduct' ? `${form.days} dia(s) descontado(s).` : operation === 'leaveDay' ? `Folga compensada: ${result.deductedMinutes} minutos descontados.` : 'Saldo atualizado.');
      setData((old) => old ? { ...old, balance_minutes: result.balanceMinutes, balanceMinutes: result.balanceMinutes } : old); load();
    } catch (e) { notify(e.message); } finally { setBusy(false); }
  }
  async function resetBalance() { if (!analystId) return; setBusy(true); try { const result = await api(`/bank/${analystId}/reset`, { method: 'POST', csrf: window.__tcCsrf, headers: { 'Idempotency-Key': crypto.randomUUID() } }); setModal(''); setData((old) => old ? { ...old, balance_minutes: result.balanceMinutes, balanceMinutes: result.balanceMinutes } : old); notify(result.noop ? 'O saldo já estava zerado.' : 'Saldo zerado.'); load(); } catch (e) { notify(e.message); } finally { setBusy(false); } }
  const currentBalance = data?.balanceMinutes ?? data?.balance_minutes ?? 0;
  const dayMinutes = Number(data?.dayMinutes ?? 504);
  const analystName = analysts.find((item) => item.id === analystId)?.name || data?.name || 'analista selecionado';
  return <><PageHeading eyebrow="Saldos individuais" title="Banco de horas" subtitle="Consulte e atualize o saldo atual do analista selecionado."><div className="heading-actions"><div className="field" style={{ minWidth: 190 }}><label htmlFor="bank-analyst">Analista</label><select id="bank-analyst" className="select" value={analystId} onChange={(e) => { setAnalystId(e.target.value); setData(null); setError(''); }}><option value="">Selecione</option>{analysts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></div><ExportExcel notify={notify} /></div></PageHeading>{error && <div className="notice">{error}</div>}{data && <><div className="stat-grid" style={{ gridTemplateColumns: 'repeat(3,minmax(0,1fr))', maxWidth: 760 }}><Stat label="Saldo atual" value={minutesLabel(currentBalance)} note="Valor líquido atual deste analista" /><Stat label="Horas extras no mês" value={summary ? minutesLabel(summary.overtimeMinutes) : '—'} note="Do ponto, descontado o que já foi zerado/descontado no banco" /><Stat label="Atrasos no mês" value={summary ? minutesLabel(summary.lateMinutes) : '—'} note="Do ponto, descontado o que já foi zerado no banco" /></div><section className="surface section-card"><div className="section-title"><div><h2>Operações</h2><p>As alterações atualizam o saldo atual e não guardam motivo ou histórico financeiro.</p></div><div className="toolbar" style={{ margin: 0 }}><Button onClick={() => { setModal('add'); setForm({ minutes: 60, days: 1 }); }}><Plus size={13} /> Adicionar minutos</Button><Button onClick={() => { setModal('remove'); setForm({ minutes: 60, days: 1 }); }}><ArrowDown size={13} /> Retirar minutos</Button><Button tone="danger" onClick={() => { setModal('deduct'); setForm({ minutes: 60, days: 1 }); }}><ArrowDown size={13} /> Descontar dia(s)</Button><Button tone="danger" onClick={() => setModal('leaveDay')} disabled={currentBalance <= dayMinutes} title={`Disponível com saldo acima de ${minutesLabel(dayMinutes)}.`}><CalendarDays size={13} /> Tirar 1 dia de folga</Button><Button tone="danger" onClick={() => setModal('reset')}><RefreshCw size={13} /> Zerar saldo</Button></div></div><p className="notice info" style={{ fontSize: 12, marginTop: 10 }}>A folga desconta {minutesLabel(dayMinutes)} do banco e só fica disponível quando o saldo superar esse valor.</p></section></>}{modal === 'reset' && <Modal title="Zerar saldo de horas?" description={`Confirme a zeragem do saldo de ${analystName}, atualmente em ${minutesLabel(currentBalance)}.`} onClose={() => setModal('')} onSubmit={resetBalance} busy={busy} submitLabel="Confirmar zeragem" danger><div className="notice info" role="note">As marcações permanecem, mas as horas extras e os atrasos do mês deste analista também serão zerados junto com o saldo. Só o que for marcado ou corrigido depois volta a contar, sempre descontado do banco dele.</div></Modal>}{modal && modal !== 'reset' && <Modal title={modal === 'deduct' ? 'Descontar dia(s)' : modal === 'leaveDay' ? 'Tirar 1 dia de folga?' : modal === 'add' ? 'Adicionar minutos' : 'Retirar minutos'} description={modal === 'deduct' ? 'Cada dia desconta o valor configurado nas regras de cálculo do saldo e abate o mesmo valor das horas extras do mês.' : modal === 'leaveDay' ? `Será descontado ${dayMinutes} min do saldo de ${analystName} e das horas extras do mês; o saldo restante será ${minutesLabel(currentBalance - dayMinutes)}.` : 'Informe a quantidade de minutos inteiros que deve ser aplicada ao saldo atual. Retirar minutos também abate o mesmo valor das horas extras do mês.'} onClose={() => setModal('')} onSubmit={submit} busy={busy} submitLabel={modal === 'deduct' ? 'Confirmar desconto' : modal === 'leaveDay' ? 'Confirmar folga' : 'Atualizar saldo'} danger={modal !== 'add'}>{modal === 'deduct' ? <div className="field"><label htmlFor="bank-days">Quantidade de dias</label><input id="bank-days" type="number" min="1" max="30" step="1" className="input" value={form.days} onChange={(e) => setForm({ ...form, days: e.target.value })} /></div> : modal === 'leaveDay' ? <div className="notice info" role="note">Esta ação só desconta o banco de horas; ela não cria marcação de ponto naquele dia.</div> : <div className="field"><label htmlFor="bank-minutes">Minutos</label><input id="bank-minutes" type="number" min="1" max="100000" step="1" className="input" value={form.minutes} onChange={(e) => setForm({ ...form, minutes: e.target.value })} /></div>}</Modal>}</>;
}

function Shifts({ notify }) {
  const [shifts, setShifts] = useState([]); const [error, setError] = useState(''); const [editing, setEditing] = useState(null); const [busy, setBusy] = useState(false);
  const load = useCallback(() => api('/shifts').then(setShifts).catch((e) => setError(e.message)), []); useEffect(() => { load(); }, [load]);
  const lunchOf = (shift) => (shift.breaks || []).find((item) => item.key === 'lunch') || null;
  function openEdit(shift) {
    const lunch = lunchOf(shift); const planned = plannedLunch(shift);
    setEditing({ ...structuredClone(shift), lunchStart: lunch?.startTime || planned?.startTime || '', lunchEnd: lunch?.endTime || planned?.endTime || '' });
  }
  async function save() {
    if (!editing.lunchStart || !editing.lunchEnd || editing.lunchEnd <= editing.lunchStart) { notify('Confira o horário de almoço: o retorno precisa ser depois da saída.'); return; }
    const toMin = (value) => Number(value.slice(0, 2)) * 60 + Number(value.slice(3, 5));
    const breaks = [{ key: 'lunch', label: 'Almoço', plannedMinutes: toMin(editing.lunchEnd) - toMin(editing.lunchStart), startTime: editing.lunchStart, endTime: editing.lunchEnd }];
    setBusy(true);
    try { await api(`/shifts/${editing.id}`, { method: 'PATCH', csrf: window.__tcCsrf, body: { name: editing.name, startTime: editing.startTime, endTime: editing.endTime, breaks } }); setEditing(null); notify('Escala atualizada. Dias já registrados mantêm os horários da época.'); await load(); }
    catch (e) { notify(e.message); } finally { setBusy(false); }
  }
  return <><PageHeading eyebrow="Horários previstos" title="Escalas" subtitle="Entrada, almoço e saída de cada escala. O almoço é de 1h em cascata: o segundo entra quando o primeiro volta, e o terceiro segue a mesma lógica." />{error && <div className="notice">{error}</div>}<div className="content-grid" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(240px,1fr))' }}>{shifts.map((shift) => { const lunch = lunchOf(shift); const planned = plannedLunch(shift); return <section className="surface section-card" key={shift.id}><div className="section-title"><div><h2>{shift.name}</h2><p>{shift.startTime} – {shift.endTime}</p></div><Clock3 size={16} color="var(--accent)" /></div><div className="stack"><div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, fontSize: 12 }}><span>Almoço</span><strong>{planned ? `${planned.startTime}–${planned.endTime}` : '—'}{lunch ? ` · ${lunch.plannedMinutes} min` : ''}</strong></div></div><Button style={{ marginTop: 18 }} onClick={() => openEdit(shift)}>Editar escala</Button></section>; })}</div>{editing && <Modal title={`Editar ${editing.name}`} description="Vale para os próximos registros; dias já registrados mantêm os horários da época." onClose={() => setEditing(null)} onSubmit={save} busy={busy}><div className="stack"><div className="field"><label>Nome</label><input className="input" value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} /></div><div className="toolbar"><div className="field"><label>Entrada</label><input type="time" className="input" value={editing.startTime} onChange={(e) => setEditing({ ...editing, startTime: e.target.value })} /></div><div className="field"><label>Saída</label><input type="time" className="input" value={editing.endTime} onChange={(e) => setEditing({ ...editing, endTime: e.target.value })} /></div></div><div className="toolbar"><div className="field"><label>Almoço · saída</label><input type="time" className="input" value={editing.lunchStart} onChange={(e) => setEditing({ ...editing, lunchStart: e.target.value })} /></div><div className="field"><label>Almoço · retorno</label><input type="time" className="input" value={editing.lunchEnd} onChange={(e) => setEditing({ ...editing, lunchEnd: e.target.value })} /></div></div></div></Modal>}</>;
}

function Personalization({ mode, setMode, theme, setTheme, accentColor, setAccentColor, animations, setAnimations, snow, setSnow, decorationIntensity, setDecorationIntensity, photoEnabled, setPhotoEnabled, photoOpacity, setPhotoOpacity, photoPlacement, setPhotoPlacement, notify }) {
  const [busy, setBusy] = useState(false);
  async function save() {
    setBusy(true);
    const settings = { colorMode: mode, theme, animations, decorationIntensity: Number(decorationIntensity), snow, accentColor, photoEnabled, photoOpacity: Number(photoOpacity), photoPlacement };
    try { await api('/settings/appearance', { method: 'PUT', csrf: window.__tcCsrf, body: settings }); notify('Personalização salva e aplicada.'); }
    catch (e) { notify(e.message); }
    finally { setBusy(false); }
  }
  return <><PageHeading eyebrow="Aparência" title="Personalização" subtitle="As alterações visuais são aplicadas imediatamente e salvas para os próximos acessos."><Button tone="primary" onClick={save} disabled={busy}><Check size={14} /> {busy ? 'Salvando…' : 'Salvar preferências'}</Button></PageHeading>
  <ThemeBanner preview theme={theme} photoEnabled={photoEnabled} photoOpacity={photoOpacity} eyebrow={`Prévia ao vivo · tema ${themeLabels[theme]}`} title="Equipe em foco" subtitle="É assim que a faixa do Dashboard fica com a foto e a intensidade escolhidas." />
  <section className="surface section-card" style={{ marginBottom: 16 }}>
    <div className="section-title"><div><h2>Tema comemorativo</h2><p>Toque numa foto para trocar o tema — cores, decoração e a faixa do Dashboard mudam na hora.</p></div><Palette size={17} color="var(--accent)" /></div>
    <div className="theme-grid" role="group" aria-label="Escolher tema comemorativo">
      {Object.entries(themeLabels).map(([key, label]) => { const photo = themePhotos[key]; const selected = theme === key; return <button key={key} type="button" className={`theme-card ${selected ? 'selected' : ''}`} aria-pressed={selected} aria-label={`Tema ${label}${selected ? ' (selecionado)' : ''}`} onClick={() => setTheme(key)}>
        <img src={photo.src} alt={photo.alt} loading="lazy" decoding="async" />
        <span className="theme-card-label">{label}{selected && <Check size={14} aria-hidden="true" />}</span>
      </button>; })}
    </div>
  </section>
  <div className="content-grid">
    <section className="surface section-card">
      <div className="section-title"><div><h2>Foto do tema</h2><p>Controla a faixa do Dashboard e o fundo geral.</p></div></div>
      <div className="stack">
        <label style={{ display: 'flex', gap: 9, alignItems: 'center', fontSize: 12 }}><input type="checkbox" checked={photoEnabled} onChange={(e) => setPhotoEnabled(e.target.checked)} /> Mostrar a foto do tema</label>
        <div className="field"><label htmlFor="photo-placement">Onde a foto aparece</label>
          <select id="photo-placement" className="select" value={photoPlacement} disabled={!photoEnabled} onChange={(e) => setPhotoPlacement(e.target.value)}>
            <option value="dashboard">Só na faixa do Dashboard</option>
            <option value="background">Faixa do Dashboard + fundo geral sutil</option>
          </select>
        </div>
        <div className="field"><label htmlFor="photo-opacity">Intensidade da foto · {photoOpacity}%</label>
          <input id="photo-opacity" type="range" min="0" max="100" step="1" value={photoOpacity} disabled={!photoEnabled} onChange={(e) => setPhotoOpacity(Number(e.target.value))} />
        </div>
        <p className="text-muted" style={{ fontSize: 11, margin: 0, lineHeight: 1.55 }}>Com a foto desligada (ou intensidade em 0%), o Dashboard volta ao título simples. O fundo geral é bem sutil e não fica atrás das tabelas e formulários. No tema Padrão a foto é discreta e também pode ser desligada.</p>
      </div>
      <div className="divider" />
      <div className="section-title"><div><h2>Modo de exibição</h2><p>Preferência aplicada imediatamente neste navegador.</p></div></div>
      <div className="toolbar"><Button tone={mode === 'light' ? 'primary' : ''} onClick={() => setMode('light')}><Sun size={14} /> Claro</Button><Button tone={mode === 'dark' ? 'primary' : ''} onClick={() => setMode('dark')}><Moon size={14} /> Escuro</Button></div>
      <div className="field" style={{ marginTop: 13 }}><label htmlFor="appearance-accent">Cor de destaque</label><input id="appearance-accent" className="input" type="color" value={accentColor} onChange={(e) => setAccentColor(e.target.value)} style={{ width: 90, padding: 4 }} /></div>
    </section>
    <section className="surface section-card">
      <div className="section-title"><div><h2>Movimento e decoração</h2><p>As opções não substituem contraste e legibilidade.</p></div></div>
      <div className="stack">
        <label style={{ display: 'flex', gap: 9, alignItems: 'center', fontSize: 12 }}><input type="checkbox" checked={animations} onChange={(e) => setAnimations(e.target.checked)} /> Ativar animações suaves</label>
        <label style={{ display: 'flex', gap: 9, alignItems: 'center', fontSize: 12 }}><input type="checkbox" checked={snow} onChange={(e) => setSnow(e.target.checked)} /> Ativar efeito de neve (apenas tema Natal)</label>
        <div className="field"><label htmlFor="decoration-intensity">Intensidade das decorações · {decorationIntensity}%</label><input id="decoration-intensity" type="range" min="0" max="100" value={decorationIntensity} onChange={(e) => setDecorationIntensity(Number(e.target.value))} /></div>
      </div>
      <div className="notice info" style={{ marginTop: 20 }}>A neve aparece quando o tema Natal está selecionado. Clique em “Salvar preferências” para guardar tema, foto e intensidade para os próximos acessos.</div>
    </section>
  </div></>;
}

function SettingsPage({ notify, refresh, setRefresh }) {
  const [rules, setRules] = useState(null); const [backupRuns, setBackupRuns] = useState([]); const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  useEffect(() => { Promise.all([api('/settings'), api('/backup-runs')]).then(([data, backups]) => { setRules(data.calculation_rules); setBackupRuns(backups.items); }).catch((e) => setError(e.message)); }, [refresh]);
  async function save() { setBusy(true); try { const distribution = typeof rules.weeklyDistribution === 'string' ? JSON.parse(rules.weeklyDistribution || '{}') : rules.weeklyDistribution; const result = await api('/settings/calculation_rules', { method: 'PUT', csrf: window.__tcCsrf, body: { ...rules, weeklyTargetMinutes: Number(rules.weeklyTargetMinutes), dayMinutes: Number(rules.dayMinutes), weeklyDistribution: distribution } }); setRules(result); notify('Parâmetros de cálculo salvos.'); setRefresh((v) => v + 1); } catch (e) { notify(e.message === 'Unexpected end of JSON input' ? 'A distribuição semanal deve ser JSON válido.' : e.message); } finally { setBusy(false); } }
  return <><PageHeading eyebrow="Regras e operação" title="Configurações" subtitle="Parâmetros de cálculo não compensam divergências de forma artificial. Ajuste e revise os exemplos antes da operação real." /><div className="content-grid"><section className="surface section-card"><div className="section-title"><div><h2>Banco de horas e jornada</h2><p>Valores internos em minutos inteiros.</p></div><Settings size={17} color="var(--accent)" /></div>{error && <div className="notice">{error}</div>}{rules && <div className="stack"><div className="field"><label>Meta semanal (minutos; 42h = 2520)</label><input type="number" className="input" value={rules.weeklyTargetMinutes} onChange={(e) => setRules({ ...rules, weeklyTargetMinutes: e.target.value })} /></div><div className="field"><label>Valor de um dia (minutos; 8h24 = 504)</label><input type="number" className="input" value={rules.dayMinutes} onChange={(e) => setRules({ ...rules, dayMinutes: e.target.value })} /></div><div className="field"><label>Distribuição semanal em JSON (dia: minutos)</label><textarea className="textarea" value={typeof rules.weeklyDistribution === 'string' ? rules.weeklyDistribution : JSON.stringify(rules.weeklyDistribution, null, 2)} onChange={(e) => setRules({ ...rules, weeklyDistribution: e.target.value })} /></div><div className="divider" /><label style={{ fontSize: 12 }}><input type="checkbox" checked={rules.creditUnusedBreaks} onChange={(e) => setRules({ ...rules, creditUnusedBreaks: e.target.checked })} /> Creditar intervalos não utilizados/reduzidos</label><label style={{ fontSize: 12 }}><input type="checkbox" checked={rules.debitLongBreaks} onChange={(e) => setRules({ ...rules, debitLongBreaks: e.target.checked })} /> Debitar intervalos acima do previsto</label><label style={{ fontSize: 12 }}><input type="checkbox" checked={rules.debitLateArrival} onChange={(e) => setRules({ ...rules, debitLateArrival: e.target.checked })} /> Debitar atraso na entrada</label><label style={{ fontSize: 12 }}><input type="checkbox" checked={rules.creditEarlyStart} onChange={(e) => setRules({ ...rules, creditEarlyStart: e.target.checked })} /> Creditar entrada antecipada</label><label style={{ fontSize: 12 }}><input type="checkbox" checked={rules.creditAfterScheduledEnd} onChange={(e) => setRules({ ...rules, creditAfterScheduledEnd: e.target.checked })} /> Creditar trabalho após a saída prevista</label><label style={{ fontSize: 12 }}><input type="checkbox" checked={rules.debitEarlyDeparture} onChange={(e) => setRules({ ...rules, debitEarlyDeparture: e.target.checked })} /> Debitar saída antecipada</label><Button tone="primary" onClick={save} disabled={busy}><Check size={14} /> {busy ? 'Salvando…' : 'Salvar regras'}</Button></div>}<div className="notice info" style={{ marginTop: 18 }}>Escalas atuais: Primeiro Horário, Escala 2 e Escala 3 equivalem a 504 min líquidos (8h24, almoço de 1h em cascata). Meta semanal: 2520 min (42h); dia bancário: 504 min.</div></section><section className="surface section-card"><div className="section-title"><div><h2>Backups</h2><p>Estado real do serviço de cópias externas.</p></div><RefreshCw size={17} color="var(--accent)" /></div><div className="notice info">Nenhum backup foi confirmado nesta sessão. O Cron do Render e o bucket privado precisam ser configurados e testados; disco local efêmero não é backup.</div>{backupRuns.length ? <div className="table-wrap"><table className="data-table"><thead><tr><th>Início</th><th>Estado</th><th>Tamanho</th><th>Resultado</th></tr></thead><tbody>{backupRuns.map((run) => <tr key={run.id}><td>{new Date(run.started_at).toLocaleString('pt-BR')}</td><td><Badge tone={run.status === 'succeeded' ? 'ok' : run.status === 'failed' ? 'error' : ''}>{run.status}</Badge></td><td>{run.size_bytes ? `${(Number(run.size_bytes) / 1048576).toFixed(2)} MB` : '—'}</td><td style={{ whiteSpace: 'normal' }}>{run.message || run.object_key || '—'}</td></tr>)}</tbody></table></div> : <div className="empty"><strong>Sem execuções consultáveis</strong>A listagem de execuções do Cron estará disponível após conectar o armazenamento privado.</div>}<p className="text-muted" style={{ fontSize: 11 }}>Retenção planejada: 30 dias, condicionada ao ciclo de vida do bucket. Consulte a documentação de restauração antes de usar cópias.</p></section></div></>;
}

export default App;
