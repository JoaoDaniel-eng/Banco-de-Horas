import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Activity, ArrowDown, ArrowLeft, ArrowRight, BarChart3, CalendarDays, Check, ChevronLeft, ChevronRight, Clock3, Download, FileSpreadsheet, FileText, Home, LogOut, Menu, Moon, Palette, PanelLeftClose, PanelLeftOpen, Plus, RefreshCw, Search, Settings, Sun, Users, Wallet, X } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, Cell, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { attendanceDraftFromRecord, attendanceBreakDrafts, attendanceSavePayload, defaultLunchForStart, fillPlannedAttendanceTimes } from './attendance-payload.js';
import { createAttendanceAutosaver } from './attendance-autosave.js';
import { balanceChartDomain } from './balance-chart.js';
import { formatDaysAndHours, minutesLabel } from './formatters.js';
import { dashboardChartEntries, neutralizeSpreadsheetText } from './dashboard-utils.js';
import { parseWeeklyDistribution } from './settings-utils.js';

const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const monthNow = () => today().slice(0, 7);
const prettyDate = (date) => date ? new Intl.DateTimeFormat('pt-BR', { timeZone: 'UTC', day: '2-digit', month: 'short', year: 'numeric' }).format(new Date(`${date}T12:00:00Z`)) : '—';
const clock = (value) => value ? String(value).slice(0, 5) : '';
const shiftLabel = (shift) => shift ? `${shift.name} · ${shift.startTime}–${shift.endTime}` : 'Sem escala';
const defaultNav = [
  { id: 'dashboard', label: 'Dashboard', icon: Home }, { id: 'attendance', label: 'Controle de ponto', icon: Clock3 },
  { id: 'bank', label: 'Banco de horas', icon: Wallet }, { id: 'analysts', label: 'Analistas', icon: Users },
  { id: 'schedule', label: 'Escalas', icon: CalendarDays }, { id: 'calendar', label: 'Calendário', icon: CalendarDays },
  { id: 'reports', label: 'Relatórios', icon: BarChart3 }, { id: 'history', label: 'Histórico', icon: Activity },
  { id: 'personalization', label: 'Personalização', icon: Palette }, { id: 'settings', label: 'Configurações', icon: Settings },
];
const themeLabels = { default: 'Padrão', christmas: 'Natal', halloween: 'Halloween', easter: 'Páscoa', 'new-year': 'Ano-Novo', valentines: 'Dia dos Namorados', 'brazil-independence': 'Independência do Brasil' };
const movementLabels = { late: 'Atraso', early_start: 'Entrada antecipada', overtime: 'Hora extra', early_departure: 'Saída antecipada', break_credit: 'Intervalo não utilizado/reduzido', break_debit: 'Intervalo acima do previsto', daily_balance: 'Saldo diário', attendance_correction: 'Correção de ponto', day_deduction: 'Desconto de dia', manual_adjustment: 'Ajuste manual', reversal: 'Compensação' };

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
function Modal({ title, description, children, onClose, onSubmit, submitLabel = 'Salvar', busy = false, danger = false }) {
  return <div className="modal-backdrop" onMouseDown={(event) => event.target === event.currentTarget && onClose?.()}><section className="modal" role="dialog" aria-modal="true" aria-label={title}><h2>{title}</h2>{description && <p>{description}</p>}{children}{onSubmit && <div className="modal-actions"><Button onClick={onClose}>Cancelar</Button><Button tone={danger ? 'danger' : 'primary'} onClick={onSubmit} disabled={busy}>{busy ? 'Salvando…' : submitLabel}</Button></div>}</section></div>;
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
  return <main className="login-page"><aside className="login-aside"><div className="brand"><span className="brand-mark">TC</span><span className="brand-name">Time Control</span></div><div className="login-copy"><h1>Horas claras.<br />Equipe em ritmo.</h1><p>Controle de ponto e banco de horas, com registros precisos e um histórico que explica cada saldo.</p></div><div className="login-foot">Acesso privado do gerente</div></aside><section className="login-form-area"><form className="login-form" onSubmit={submit}><div className="eyebrow">Área administrativa</div><h2>Acessar o Time Control</h2><p>Entre com as credenciais do gerente. Não há cadastro público.</p>{!databaseReady && <div className="notice info" role="status">{databaseMessage || 'Banco de dados ainda não configurado. O login ficará disponível quando PostgreSQL/Neon for conectado.'}</div>}<div className="field"><label htmlFor="username">Usuário</label><input className="input" autoComplete="username" id="username" value={username} onChange={(e) => setUsername(e.target.value)} required maxLength={120} /></div><div className="field"><label htmlFor="password">Senha</label><input className="input" type="password" autoComplete="current-password" id="password" value={password} onChange={(e) => setPassword(e.target.value)} required maxLength={1024} /></div>{error && <p className="field-error" role="alert">{error}</p>}<Button tone="primary" disabled={busy} style={{ width: '100%', marginTop: 6 }}>{busy ? 'Verificando…' : 'Entrar'}</Button></form></section></main>;
}

function App() {
  const [session, setSession] = useState('loading'); const [username, setUsername] = useState(''); const [csrf, setCsrf] = useState('');
  const [dbReady, setDbReady] = useState(true); const [dbMessage, setDbMessage] = useState(''); const [page, setPage] = useState('dashboard');
  const [collapsed, setCollapsed] = useState(localStorage.getItem('tc.sidebar') === 'collapsed'); const [mobileOpen, setMobileOpen] = useState(false);
  const [mode, setMode] = useState(localStorage.getItem('tc.mode') || 'light'); const [theme, setTheme] = useState(localStorage.getItem('tc.theme') || 'default');
  const [accentColor, setAccentColor] = useState('#146C70'); const [animations, setAnimations] = useState(true); const [snow, setSnow] = useState(false); const [decorationIntensity, setDecorationIntensity] = useState(20);
  const [toast, setToast] = useState(''); const [refresh, setRefresh] = useState(0); const [logoutBusy, setLogoutBusy] = useState(false);
  const notify = useCallback((message) => { setToast(message); window.clearTimeout(window.__tcToast); window.__tcToast = window.setTimeout(() => setToast(''), 3200); }, []);
  useEffect(() => {
    const root = document.documentElement;
    root.dataset.mode = mode; root.dataset.theme = theme; root.dataset.animations = animations ? 'on' : 'off';
    root.dataset.snow = snow && theme === 'christmas' && decorationIntensity > 0 ? 'on' : 'off';
    root.style.setProperty('--accent', accentColor);
    root.style.setProperty('--accent-soft', `color-mix(in srgb, ${accentColor}, transparent 88%)`);
    root.style.setProperty('--decoration-opacity', String(Math.max(0, Math.min(100, Number(decorationIntensity))) / 100));
    localStorage.setItem('tc.mode', mode); localStorage.setItem('tc.theme', theme);
  }, [mode, theme, accentColor, animations, snow, decorationIntensity]);
  useEffect(() => { localStorage.setItem('tc.sidebar', collapsed ? 'collapsed' : 'expanded'); }, [collapsed]);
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
          if (appearance) {
            setMode(appearance.colorMode || 'light'); setTheme(appearance.theme || 'default');
            setAccentColor(appearance.accentColor || '#146C70'); setAnimations(appearance.animations !== false);
            setSnow(Boolean(appearance.snow)); setDecorationIntensity(Number(appearance.decorationIntensity ?? 20));
          }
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
  if (session === 'logged_out') return <Login csrf={csrf} setCsrf={setCsrf} databaseReady={dbReady} databaseMessage={dbMessage} onLogin={(name) => { setUsername(name); setDbReady(true); setSession('authenticated'); setPage('dashboard'); }} />;
  const navItem = defaultNav.find((item) => item.id === page) || defaultNav[0];
  return <><div className={`mobile-overlay ${mobileOpen ? 'show' : ''}`} onClick={() => setMobileOpen(false)} /><div className={`tc-shell ${collapsed ? 'collapsed' : ''}`}><aside className={`sidebar ${mobileOpen ? 'mobile-open' : ''}`}><div className="brand"><span className="brand-mark">TC</span>{!collapsed && <span className="brand-name">Time Control</span>}</div><div className="nav-label">Gestão da equipe</div><nav className="nav-list" aria-label="Navegação principal">{defaultNav.map((item) => { const Icon = item.icon; return <button key={item.id} className={`nav-item ${page === item.id ? 'active' : ''}`} onClick={() => { setPage(item.id); setMobileOpen(false); }} title={collapsed ? item.label : undefined}><Icon size={17} strokeWidth={1.8} />{!collapsed && <span>{item.label}</span>}</button>; })}</nav><div className="sidebar-bottom"><button className="nav-item" onClick={logout} disabled={logoutBusy} title={collapsed ? 'Sair' : undefined}><LogOut size={17} />{!collapsed && <span>{logoutBusy ? 'Saindo…' : 'Sair'}</span>}</button><button className="collapse-button" onClick={() => setCollapsed((value) => !value)} aria-label={collapsed ? 'Expandir menu' : 'Recolher menu'}>{collapsed ? <PanelLeftOpen size={16} /> : <PanelLeftClose size={16} />}</button></div></aside><section className="main"><header className="topbar"><div style={{ display: 'flex', alignItems: 'center', gap: 12 }}><IconButton title="Abrir menu" className="mobile-menu" onClick={() => setMobileOpen(true)}><Menu size={17} /></IconButton><div><div className="top-title">{navItem.label}</div><div className="top-subtitle">Gestão do ponto e do banco de horas</div></div></div><div className="top-actions"><IconButton title={mode === 'light' ? 'Ativar modo escuro' : 'Ativar modo claro'} onClick={() => setMode(mode === 'light' ? 'dark' : 'light')}>{mode === 'light' ? <Moon size={16} /> : <Sun size={16} />}</IconButton><div className="user-chip"><div className="avatar">{(username || 'G').slice(0, 1).toUpperCase()}</div><span className="user-label" style={{ fontSize: 12 }}>{username}</span></div></div></header><main className="page"><PageContent page={page} notify={notify} refresh={refresh} setRefresh={setRefresh} mode={mode} setMode={setMode} theme={theme} setTheme={setTheme} accentColor={accentColor} setAccentColor={setAccentColor} animations={animations} setAnimations={setAnimations} snow={snow} setSnow={setSnow} decorationIntensity={decorationIntensity} setDecorationIntensity={setDecorationIntensity} /></main></section></div>{toast && <div className="toast" role="status" style={{ position: 'fixed', bottom: 22, right: 22, zIndex: 30, background: 'var(--ink)', color: 'var(--surface)', borderRadius: 9, padding: '12px 16px', fontSize: 12, boxShadow: 'var(--shadow)' }}>{toast}</div>}</>;
}

function PageContent(props) {
  if (props.page === 'dashboard') return <Dashboard {...props} />;
  if (props.page === 'analysts') return <Analysts {...props} />;
  if (props.page === 'attendance') return <Attendance {...props} />;
  if (props.page === 'bank') return <Bank {...props} />;
  if (props.page === 'calendar') return <CalendarPage {...props} />;
  if (props.page === 'schedule') return <Shifts {...props} />;
  if (props.page === 'reports' || props.page === 'history') return <Reports {...props} history={props.page === 'history'} />;
  if (props.page === 'personalization') return <Personalization {...props} />;
  if (props.page === 'settings') return <SettingsPage {...props} />;
  return null;
}

function Dashboard({ notify, refresh }) {
  const [analysts, setAnalysts] = useState([]); const [report, setReport] = useState([]); const [attendance, setAttendance] = useState([]); const [summary, setSummary] = useState({ overtimeMinutes: 0, lateMinutes: 0 }); const [error, setError] = useState(''); const [busy, setBusy] = useState(true);
  useEffect(() => { let live = true; setBusy(true); const month = monthNow(); Promise.all([api('/analysts'), api(`/reports?from=${month}-01&to=${today()}`), api(`/attendance?date=${today()}`), api(`/dashboard/summary?month=${month}`)]).then(([a, r, t, summaryResult]) => { if (live) { setAnalysts(a); setReport(r.items); setAttendance(t); setSummary(summaryResult); setError(''); } }).catch((err) => { if (live) setError(err.message); }).finally(() => live && setBusy(false)); return () => { live = false; }; }, [refresh]);
  const stats = useMemo(() => { const positives = analysts.reduce((sum, a) => sum + Math.max(0, Number(a.balanceMinutes)), 0); const negatives = analysts.reduce((sum, a) => sum + Math.min(0, Number(a.balanceMinutes)), 0); const extras = Number(summary.overtimeMinutes || 0); const lates = Number(summary.lateMinutes || 0); return { positives, negatives, extras, lates }; }, [analysts, summary]);
  const chart = dashboardChartEntries(analysts); const chartDomain = balanceChartDomain(chart.map((entry) => entry.saldo));
  const currentMinute = Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date()).replace(':', ''));
  function statusFor(row) { if (row.is_day_off) return 'Folga'; if (!row.shift_snapshot) return 'Sem escala'; if (!row.entry_time) return currentMinute > Number(row.shift_snapshot.startTime.replace(':', '')) ? 'Registro pendente' : 'Aguardando entrada'; if (row.status === 'complete') return 'Finalizado'; const activeBreak = (row.breaks || []).find((item) => item.startTime && item.endTime && Number(item.startTime.replace(':', '')) <= currentMinute && Number(item.endTime.replace(':', '')) >= currentMinute); return activeBreak ? 'Almoço' : 'Trabalhando'; }
  const recent = [...report].sort((a, b) => new Date(b.created_at) - new Date(a.created_at)).slice(0, 6);
  return <><PageHeading eyebrow="Visão geral" title="Equipe em foco" subtitle="Acompanhe as marcações e os saldos registrados no sistema."><Button onClick={() => window.location.reload()}><RefreshCw size={14} /> Atualizar</Button></PageHeading>{error && <div className="notice">{error}</div>}<div className="stat-grid"><Stat label="Analistas cadastrados" value={busy ? '—' : analysts.length} note="Pessoas ativas" /><Stat label="Trabalhando agora" value={busy ? '—' : attendance.filter((row) => statusFor(row) === 'Trabalhando').length} note="Com marcação aberta" /><Stat label="Saldo positivo da equipe" value={minutesLabel(stats.positives)} note="Soma dos créditos atuais" /><Stat label="Saldo negativo da equipe" value={minutesLabel(stats.negatives)} note="Soma dos débitos atuais" /><Stat label="Horas extras no mês" value={minutesLabel(stats.extras)} note="Lançamentos do mês" /><Stat label="Atrasos no mês" value={minutesLabel(stats.lates)} note="Minutos debitados" /></div><div className="content-grid"><section className="surface section-card"><div className="section-title"><div><h2>Situação de hoje</h2><p>{prettyDate(today())} · estado calculado a partir das marcações</p></div><Clock3 size={17} color="var(--accent)" /></div>{busy ? <div className="loading">Consultando registros…</div> : attendance.length ? <div className="table-wrap"><table className="data-table"><thead><tr><th>Analista</th><th>Escala</th><th>Entrada</th><th>Situação</th><th>Saldo</th></tr></thead><tbody>{attendance.map((row) => <tr key={row.analyst_id}><td><Person name={row.name} /></td><td className="text-muted">{shiftLabel(row.shift_snapshot)}</td><td className="number">{clock(row.entry_time) || '—'}</td><td><Badge tone={statusFor(row) === 'Registro pendente' ? 'warn' : statusFor(row) === 'Trabalhando' ? 'ok' : ''}>{statusFor(row)}</Badge></td><td className="number">{row.daily_balance_minutes == null ? '—' : minutesLabel(row.daily_balance_minutes)}</td></tr>)}</tbody></table></div> : <div className="empty"><strong>Nenhum analista cadastrado</strong>Cadastre a equipe para começar a acompanhar a rotina.</div>}</section><div className="stack"><section className="surface section-card"><div className="section-title"><div><h2>Banco por analista</h2><p>Saldo atual em horas · créditos acima de zero, débitos abaixo</p></div><BarChart3 size={17} color="var(--accent)" /></div>{chart.length ? <div className="chart-box"><ResponsiveContainer width="100%" height="100%"><BarChart data={chart} margin={{ top: 8, right: 4, left: -18, bottom: 0 }}><CartesianGrid strokeDasharray="3 3" stroke="var(--line)" vertical={false} /><XAxis dataKey="name" tick={{ fontSize: 10, fill: 'var(--muted)' }} axisLine={false} tickLine={false} /><YAxis domain={chartDomain} allowDataOverflow tickCount={5} tickFormatter={(value) => `${Number(value).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}h`} tick={{ fontSize: 9, fill: 'var(--muted)' }} axisLine={false} tickLine={false} /><ReferenceLine y={0} stroke="var(--muted)" strokeDasharray="3 3" /><Tooltip formatter={(value) => [`${Number(value).toFixed(2)}h`, 'Saldo']} contentStyle={{ background: 'var(--surface)', borderColor: 'var(--line)', borderRadius: 8, fontSize: 11 }} /><Bar dataKey="saldo" radius={0}>{chart.map((entry, i) => <Cell key={entry.id} fill={entry.saldo < 0 ? 'var(--danger)' : i % 2 ? 'var(--accent)' : '#3d8587'} />)}</Bar></BarChart></ResponsiveContainer></div> : <div className="empty">O gráfico será preenchido com os saldos reais dos analistas.</div>}</section><section className="surface section-card"><div className="section-title"><div><h2>Movimentações recentes</h2><p>Registros financeiros deste mês</p></div><Activity size={17} color="var(--accent)" /></div>{recent.length ? <div className="stack">{recent.map((item) => <div key={item.id} style={{ display: 'flex', justifyContent: 'space-between', gap: 12, fontSize: 11 }}><div><div style={{ fontWeight: 550 }}>{item.analyst_name} · {movementLabels[item.movement_type] || item.movement_type}</div><div className="text-muted" style={{ marginTop: 3 }}>{prettyDate(String(item.occurred_on).slice(0, 10))}</div></div><strong className={`number ${item.amount_minutes < 0 ? 'negative' : 'positive'}`}>{minutesLabel(item.amount_minutes)}</strong></div>)}</div> : <div className="empty" style={{ padding: '12px 6px' }}>Ainda não há movimentações neste período.</div>}</section></div></div></>;
}

function Analysts({ notify, refresh, setRefresh }) {
  const [rows, setRows] = useState([]); const [error, setError] = useState(''); const [modal, setModal] = useState(null); const [name, setName] = useState(''); const [busy, setBusy] = useState(false);
  const load = useCallback(() => api('/analysts').then(setRows).catch((e) => setError(e.message)), []);
  useEffect(() => { load(); }, [load, refresh]);
  function openAdd() { setName(''); setModal({ type: 'add' }); }
  function openEdit(row) { setName(row.name); setModal({ type: 'edit', row }); }
  async function save() { if (!name.trim()) return; setBusy(true); try { if (modal.type === 'add') await api('/analysts', { method: 'POST', csrf: window.__tcCsrf, body: { name: name.trim() } }); else await api(`/analysts/${modal.row.id}`, { method: 'PATCH', csrf: window.__tcCsrf, body: { name: name.trim() } }); setModal(null); notify(modal.type === 'add' ? 'Analista adicionado.' : 'Nome atualizado.'); setRefresh((v) => v + 1); } catch (e) { notify(e.message); } finally { setBusy(false); } }
  async function archive() { setBusy(true); try { await api(`/analysts/${modal.row.id}`, { method: 'DELETE', csrf: window.__tcCsrf }); setModal(null); notify('Analista arquivado. O histórico financeiro foi preservado.'); setRefresh((v) => v + 1); } catch (e) { notify(e.message); } finally { setBusy(false); } }
  return <><PageHeading eyebrow="Pessoas" title="Analistas" subtitle="Cadastre os nomes da equipe e consulte o saldo atual de cada pessoa."><Button tone="primary" onClick={openAdd}><Plus size={15} /> Adicionar analista</Button></PageHeading>{error && <div className="notice">{error}</div>}<section className="surface section-card"><div className="section-title"><div><h2>Equipe cadastrada</h2><p>{rows.length} analista{rows.length === 1 ? '' : 's'} ativo{rows.length === 1 ? '' : 's'}</p></div><Users size={17} color="var(--accent)" /></div>{rows.length ? <div className="table-wrap"><table className="data-table"><thead><tr><th>Analista</th><th>Saldo bancário</th><th>Cadastrado em</th><th style={{ textAlign: 'right' }}>Ações</th></tr></thead><tbody>{rows.map((row) => <tr key={row.id}><td><Person name={row.name} initials={row.initials} /></td><td className={`number ${row.balanceMinutes < 0 ? 'negative' : ''}`}>{minutesLabel(row.balanceMinutes)}</td><td className="text-muted">{prettyDate(String(row.created_at).slice(0, 10))}</td><td><div className="row-actions"><Button size="small" onClick={() => openEdit(row)}>Editar</Button><Button size="small" tone="danger" onClick={() => setModal({ type: 'delete', row })}>Excluir</Button></div></td></tr>)}</tbody></table></div> : <div className="empty"><strong>Cadastre o primeiro analista</strong>Os nomes são inseridos pelo gerente e não são contas de acesso.<br /><Button tone="primary" size="small" onClick={openAdd} style={{ marginTop: 13 }}><Plus size={13} /> Adicionar</Button></div>}</section>{modal?.type === 'add' || modal?.type === 'edit' ? <Modal title={modal.type === 'add' ? 'Adicionar analista' : 'Editar nome'} description="O cadastro contém apenas o nome do analista." onClose={() => setModal(null)} onSubmit={save} busy={busy}><div className="field"><label htmlFor="analyst-name">Nome</label><input id="analyst-name" autoFocus className="input" maxLength={120} value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && save()} /></div></Modal> : null}{modal?.type === 'delete' && <Modal title="Arquivar analista?" description={`${modal.row.name} sairá da lista ativa; o acesso da pessoa não é removido por esta ação. Os registros de ponto e o histórico financeiro serão preservados.`} onClose={() => setModal(null)} onSubmit={archive} busy={busy} submitLabel="Confirmar exclusão" danger />}</>;
}

function TimeHintInput({ value, hint, disabled, ariaLabel, onChange }) {
  return <span className="time-hint-input">
    <input type="time" className={`input table-input ${!value && hint ? 'time-hint-input__field--hint' : ''}`} disabled={disabled} value={value || ''} aria-label={ariaLabel} onChange={onChange} />
    {!value && hint && <span className="time-hint-input__text" aria-hidden="true">previsto {hint}</span>}
  </span>;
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
    const savedSnapshotIsSelected = row.attendance_id && String(draft.shiftTemplateId) === String(row.shift_snapshot?.id);
    const shift = savedSnapshotIsSelected ? row.shift_snapshot : templates.find((item) => String(item.id) === String(draft.shiftTemplateId)) || row.shift_snapshot;
    return attendanceSavePayload(row, draft, shift, forDate);
  }
  function queueAttendanceSave(row, draft, forDate = dateRef.current, templates = shiftsRef.current) {
    const payload = makePayload(row, draft, forDate, templates);
    if (!payload || !autosaverRef.current) return;
    const key = `${forDate}:${row.analyst_id}`;
    const version = autosaverRef.current.schedule(key, payload);
    latestVersionRef.current.set(key, version);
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
        setSaveStates((current) => ({ ...current, [payload.analystId]: { status, message: saveError?.message || '', errorStatus: saveError?.status || null, errorCode: saveError?.code || null } }));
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
        if (row) queueAttendanceSave(row, nextDrafts[analystId], requestedDate, templates);
      }
    } catch (loadError) {
      if (dateRef.current === requestedDate) setError(loadError.message);
    }
  }, [date]);

  useEffect(() => { mountedRef.current = true; load(); return () => { mountedRef.current = false; autosaverRef.current?.flushAll(); }; }, [load]);

  function change(id, key, value, breakKey, field) {
    const previous = draftsRef.current[id] || { breaks: {} };
    const nextDraft = { ...previous, breaks: { ...(previous.breaks || {}) } };
    if (breakKey && field === 'skipped') nextDraft.breaks[breakKey] = value
      ? { startTime: '', endTime: '', skipped: true }
      : { startTime: '', endTime: '', skipped: false };
    else if (breakKey) nextDraft.breaks[breakKey] = { ...(nextDraft.breaks[breakKey] || {}), [field]: value, skipped: false };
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
      return true;
    } catch (scheduleError) {
      if (scheduleVersionRef.current.get(key) === version && dateRef.current === selectedDate) {
        setScheduleStates((current) => ({ ...current, [row.analyst_id]: 'error' }));
        notify(`A escala não foi salva: ${scheduleError.message}`);
      }
      return false;
    }
  }

  function chooseShift(row, value) {
    const selectedShift = shiftsRef.current.find((item) => String(item.id) === value);
    const shift = row.attendance_id && String(row.shift_snapshot?.id) === String(value) ? row.shift_snapshot : selectedShift;
    if (!shift) return;
    const previous = draftsRef.current[row.analyst_id] || {};
    const hasPendingMark = Boolean(readCachedDrafts(dateRef.current)[row.analyst_id]);
    const hasSavedMark = Boolean(row.attendance_id || hasPendingMark);
    const nextDraft = {
      ...previous,
      shiftTemplateId: value,
      breaks: hasSavedMark
        ? attendanceBreakDrafts(shift.breaks || [], row.breaks || [], previous.breaks || {})
        : attendanceBreakDrafts(shift.breaks || [], [], previous.breaks || {}),
    };
    const next = { ...draftsRef.current, [row.analyst_id]: nextDraft };
    draftsRef.current = next; setDrafts(next);
    setSaveStates((current) => { const updated = { ...current }; delete updated[row.analyst_id]; return updated; });
    setScheduleStates((current) => { const updated = { ...current }; delete updated[row.analyst_id]; return updated; });
    if (row.attendance_id || hasPendingMark) {
      storeCachedDraft(dateRef.current, row.analyst_id, nextDraft);
      queueAttendanceSave(row, nextDraft, dateRef.current, shiftsRef.current);
    } else void saveSchedule(row, shift);
  }

  function fillPlanned(row) {
    const previous = draftsRef.current[row.analyst_id] || {};
    const keepsSavedSnapshot = row.shift_snapshot && String(previous.shiftTemplateId) === String(row.shift_snapshot.id);
    const shift = keepsSavedSnapshot ? row.shift_snapshot : shiftsRef.current.find((item) => String(item.id) === String(previous.shiftTemplateId)) || row.shift_snapshot;
    if (!shift) return;
    const nextDraft = fillPlannedAttendanceTimes(previous, shift);
    const next = { ...draftsRef.current, [row.analyst_id]: nextDraft };
    draftsRef.current = next; setDrafts(next);
    storeCachedDraft(dateRef.current, row.analyst_id, nextDraft);
    setSaveStates((current) => { const updated = { ...current }; delete updated[row.analyst_id]; return updated; });
    queueAttendanceSave(row, nextDraft, dateRef.current, shiftsRef.current);
  }

  const displayRows = rows.map((row) => {
    const selected = shifts.find((item) => String(item.id) === String(drafts[row.analyst_id]?.shiftTemplateId));
    const keepsHistoricalSnapshot = row.attendance_id && String(drafts[row.analyst_id]?.shiftTemplateId) === String(row.shift_snapshot?.id);
    return { ...row, shift_snapshot: keepsHistoricalSnapshot ? row.shift_snapshot : selected || row.shift_snapshot };
  });

  return <><PageHeading eyebrow="Registro diário" title="Controle de ponto" subtitle="Selecione uma escala; confirme os horários previstos pelo botão ou informe as marcações reais."><div className="field" style={{ minWidth: 150 }}><label htmlFor="attendance-date">Data</label><input id="attendance-date" type="date" className="input" value={date} onChange={(event) => { autosaverRef.current?.flushAll(); setDate(event.target.value); }} /></div></PageHeading>{error && <div className="notice">{error}</div>}<section className="surface section-card"><div className="section-title"><div><h2>Marcações · {prettyDate(date)}</h2><p>Ao apagar um horário, a correção também atualiza o banco de horas.</p></div></div>{rows.length ? <div className="table-wrap"><table className="data-table" style={{ minWidth: 1380 }}><thead><tr><th>Analista</th><th>Escala</th><th>Horários previstos</th><th>Entrada</th><th>Almoço · saída</th><th>Almoço · retorno</th><th>Sem almoço</th><th>Saída</th><th>Trabalhado</th><th>Saldo</th><th>Registro</th><th>Salvamento</th></tr></thead><tbody>{displayRows.map((row) => {
    const draft = drafts[row.analyst_id]; const shift = row.shift_snapshot; const plan = shift?.breaks || [];
    const br = (key) => draft?.breaks?.[key] || {}; const hasLunch = plan.some((item) => item.key === 'lunch'); const inputDisabled = !shift; const plannedLunch = defaultLunchForStart(shift?.startTime);
    const saveState = saveStates[row.analyst_id]; const scheduleState = scheduleStates[row.analyst_id];
    const statusText = saveState?.status === 'waiting' ? 'Salvando em instantes…' : saveState?.status === 'saving' ? 'Salvando…' : saveState?.status === 'saved' ? 'Salvo automaticamente' : saveState?.status === 'error' && saveState.errorStatus === 422 ? saveState.message : saveState?.status === 'error' ? 'Falha ao salvar' : scheduleState === 'saving' ? 'Salvando escala…' : scheduleState === 'saved' ? 'Escala salva' : scheduleState === 'error' ? 'Falha ao salvar escala' : 'Altere um horário para atualizar';
    const retryKey = `${date}:${row.analyst_id}`;
    return <tr key={row.analyst_id}><td><Person name={row.name} /></td><td><select aria-label={`Escala de ${row.name}`} className="select table-input" value={draft?.shiftTemplateId || ''} onChange={(event) => chooseShift(row, event.target.value)}><option value="" disabled={Boolean(draft?.shiftTemplateId)}>Selecione escala</option>{shifts.map((item) => <option value={item.id} key={item.id} disabled={item.active === false}>{item.name}{item.active === false ? ' · inativa' : ''} · {item.startTime}–{item.endTime}</option>)}</select></td><td><Button size="small" onClick={() => fillPlanned(row)} disabled={!shift}>Usar horários previstos</Button></td><td><TimeHintInput value={draft?.entryTime} hint={shift?.startTime} disabled={inputDisabled} ariaLabel={`Entrada de ${row.name}`} onChange={(event) => change(row.analyst_id, 'entryTime', event.target.value)} /></td><td><TimeHintInput value={br('lunch').startTime} hint={hasLunch && !br('lunch').skipped ? plannedLunch?.startTime : null} disabled={inputDisabled || !hasLunch || Boolean(br('lunch').skipped)} ariaLabel={`Saída para almoço de ${row.name}`} onChange={(event) => change(row.analyst_id, '', event.target.value, 'lunch', 'startTime')} /></td><td><TimeHintInput value={br('lunch').endTime} hint={hasLunch && !br('lunch').skipped ? plannedLunch?.endTime : null} disabled={inputDisabled || !hasLunch || Boolean(br('lunch').skipped)} ariaLabel={`Retorno do almoço de ${row.name}`} onChange={(event) => change(row.analyst_id, '', event.target.value, 'lunch', 'endTime')} /></td><td><label><input type="checkbox" aria-label={`Sem almoço de ${row.name}`} checked={Boolean(br('lunch').skipped)} onChange={(event) => change(row.analyst_id, '', event.target.checked, 'lunch', 'skipped')} disabled={inputDisabled || !hasLunch} /> Sem almoço</label></td><td><TimeHintInput value={draft?.exitTime} hint={shift?.endTime} disabled={inputDisabled} ariaLabel={`Saída de ${row.name}`} onChange={(event) => change(row.analyst_id, 'exitTime', event.target.value)} /></td><td className="number">{row.minutes_worked == null ? '—' : minutesLabel(row.minutes_worked)}</td><td className="number">{row.daily_balance_minutes == null ? '—' : minutesLabel(row.daily_balance_minutes)}</td><td><Badge tone={row.status === 'complete' ? 'ok' : 'warn'}>{row.status === 'complete' ? 'Completo' : 'Pendente'}</Badge></td><td><div className={`autosave-status ${saveState?.status === 'error' || scheduleState === 'error' ? 'error' : ''}`} role="status">{statusText}{saveState?.status === 'error' && saveState.errorStatus !== 422 && <button className="autosave-retry" onClick={() => autosaverRef.current?.retry(retryKey)}>Tentar novamente</button>}{scheduleState === 'error' && <button className="autosave-retry" onClick={() => { const selected = shiftsRef.current.find((item) => String(item.id) === String(draftsRef.current[row.analyst_id]?.shiftTemplateId)); if (selected) void saveSchedule(row, selected); }}>Tentar novamente</button>}</div></td></tr>;
  })}</tbody></table></div> : <div className="empty"><strong>Nenhum analista ativo para esta data</strong>Cadastre pessoas para começar a registrar ponto.</div>}<div className="notice info" style={{ marginTop: 14 }}>Os horários previstos são apenas sugestões. Só serão salvos como marcações se você digitar ou usar “Usar horários previstos”. Marque “Sem almoço” para registrar o intervalo não realizado; marcações incompletas ficam pendentes.</div></section></>;
}

function Bank({ notify }) {
  const [analysts, setAnalysts] = useState([]); const [analystId, setAnalystId] = useState(''); const [data, setData] = useState(null); const [error, setError] = useState(''); const [modal, setModal] = useState(''); const [form, setForm] = useState({ minutes: 60, days: 1, date: today(), reason: '' }); const [busy, setBusy] = useState(false);
  useEffect(() => { api('/analysts').then((list) => { setAnalysts(list); if (list.length && !analystId) setAnalystId(list[0].id); }).catch((e) => setError(e.message)); }, []);
  const load = useCallback(() => { if (analystId) api(`/bank?analystId=${analystId}`).then((d) => { setData(d); setError(''); }).catch((e) => setError(e.message)); }, [analystId]);
  useEffect(() => { load(); }, [load]);
  async function submit() { setBusy(true); try { const minutes = Math.round(Number(form.minutes) * 60) * (modal === 'remove' ? -1 : 1); const url = modal === 'deduct' ? `/bank/${analystId}/deduct-days` : `/bank/${analystId}/adjustments`; const body = modal === 'deduct' ? { days: Number(form.days), date: form.date, reason: form.reason } : { minutes, date: form.date, reason: form.reason }; const result = await api(url, { method: 'POST', csrf: window.__tcCsrf, headers: { 'Idempotency-Key': crypto.randomUUID() }, body }); setModal(''); setForm({ minutes: 60, days: 1, date: today(), reason: '' }); notify(modal === 'deduct' ? `${form.days} dia(s) descontado(s).` : 'Ajuste registrado no histórico.'); setData((old) => old ? { ...old, balance_minutes: result.balance_after ?? result.balanceMinutes, balanceMinutes: result.balance_after ?? result.balanceMinutes, localBalanceMinutes: result.balance_after ?? result.balanceMinutes } : old); load(); } catch (e) { notify(e.message); } finally { setBusy(false); } }
  async function resetBalance() {
    if (!analystId) return;
    setBusy(true);
    try {
      const result = await api(`/bank/${analystId}/reset`, { method: 'POST', csrf: window.__tcCsrf, headers: { 'Idempotency-Key': crypto.randomUUID() }, body: { date: today() } });
      setModal('');
      setData((old) => old ? { ...old, balance_minutes: result.balanceMinutes, balanceMinutes: result.balanceMinutes, localBalanceMinutes: result.balanceMinutes } : old);
      notify(result.noop ? 'O saldo já estava zerado; nenhuma movimentação foi criada.' : 'Saldo zerado. A compensação foi registrada no histórico financeiro.');
      load();
    } catch (e) { notify(e.message); }
    finally { setBusy(false); }
  }
  const currentBalance = data?.balanceMinutes ?? data?.balance_minutes ?? 0;
  const analystName = analysts.find((item) => item.id === analystId)?.name || data?.name || 'analista selecionado'; const dayMinutes = Number(data?.dayMinutes || 450); const balanceFormatted = data?.localBalanceMinutes === currentBalance ? formatDaysAndHours(currentBalance, dayMinutes) : data?.balanceFormatted || formatDaysAndHours(currentBalance, dayMinutes);
  return <><PageHeading eyebrow="Saldos individuais" title="Banco de horas" subtitle="Movimentações em minutos inteiros, com motivo e saldo anterior/atualizado."><div className="field" style={{ minWidth: 190 }}><label htmlFor="bank-analyst">Analista</label><select id="bank-analyst" className="select" value={analystId} onChange={(e) => setAnalystId(e.target.value)}><option value="">Selecione</option>{analysts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></div></PageHeading>{error && <div className="notice">{error}</div>}{data && <><div className="stat-grid" style={{ gridTemplateColumns: 'minmax(0, 1fr)', maxWidth: 520 }}><Stat label="Saldo atual" value={balanceFormatted} note={`${minutesLabel(currentBalance)} · saldo líquido em minutos convertidos`} /></div><section className="surface section-card"><div className="section-title"><div><h2>Operações</h2><p>O valor padrão de um dia é 7h30 e pode ser ajustado nas configurações.</p></div><div className="toolbar" style={{ margin: 0 }}><Button onClick={() => { setModal('add'); setForm({ ...form, minutes: 60, reason: '' }); }}><Plus size={13} /> Adicionar horas</Button><Button onClick={() => { setModal('remove'); setForm({ ...form, minutes: 60, reason: '' }); }}><ArrowDown size={13} /> Retirar horas</Button><Button tone="danger" onClick={() => { setModal('deduct'); setForm({ ...form, days: 1, reason: '' }); }}><ArrowDown size={13} /> Descontar dia</Button><Button tone="danger" onClick={() => setModal('reset')}><RefreshCw size={13} /> Zerar horas</Button></div></div><div className="table-wrap"><table className="data-table"><thead><tr><th>Data</th><th>Tipo</th><th>Movimentação</th><th>Saldo anterior</th><th>Saldo atualizado</th><th>Motivo</th></tr></thead><tbody>{data.history.length ? data.history.map((item) => <tr key={item.id}><td>{prettyDate(String(item.occurred_on).slice(0, 10))}</td><td>{movementLabels[item.movement_type] || item.movement_type}</td><td className={`number ${item.amount_minutes < 0 ? 'negative' : 'positive'}`}>{minutesLabel(item.amount_minutes)}</td><td className="number">{minutesLabel(item.balance_before)}</td><td className="number">{minutesLabel(item.balance_after)}</td><td style={{ whiteSpace: 'normal', maxWidth: 360 }}>{item.reason}</td></tr>) : <tr><td colSpan="6" className="empty">Ainda não há movimentações.</td></tr>}</tbody></table></div></section></>}{modal === 'reset' && <Modal title="Zerar saldo de horas?" description={`Confirme a zeragem do saldo de ${analystName}, atualmente em ${balanceFormatted} (${minutesLabel(currentBalance)}).`} onClose={() => setModal('')} onSubmit={resetBalance} busy={busy} submitLabel="Confirmar zeragem" danger><div className="notice info" role="note">Esta ação não apaga nem altera as marcações de ponto. Um lançamento compensatório será acrescentado ao histórico financeiro, que continuará rastreável.</div></Modal>}{modal && modal !== 'reset' && <Modal title={modal === 'deduct' ? 'Descontar dia(s)' : modal === 'add' ? 'Adicionar horas' : 'Retirar horas'} description={modal === 'deduct' ? 'Cada dia desconta exatamente o valor configurado (inicialmente 7h30). A operação é registrada como movimentação financeira.' : 'O ajuste em horas será convertido em minutos inteiros e ficará registrado no histórico.'} onClose={() => setModal('')} onSubmit={submit} busy={busy} submitLabel={modal === 'deduct' ? 'Confirmar desconto' : 'Registrar ajuste'} danger={modal !== 'add'}><div className="stack">{modal === 'deduct' ? <div className="field"><label>Quantidade de dias</label><input type="number" min="1" max="30" className="input" value={form.days} onChange={(e) => setForm({ ...form, days: e.target.value })} /></div> : <div className="field"><label>Horas</label><input type="number" min="0.25" step="0.25" className="input" value={form.minutes} onChange={(e) => setForm({ ...form, minutes: e.target.value })} /></div>}<div className="field"><label>Data</label><input type="date" className="input" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} /></div><div className="field"><label>Motivo</label><textarea className="textarea" maxLength={1000} value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} /></div></div></Modal>}</>;
}
function CalendarPage({ notify }) {
  const [month, setMonth] = useState(monthNow()); const [data, setData] = useState({ analysts: [], assignments: [] }); const [shifts, setShifts] = useState([]); const [selected, setSelected] = useState(null); const [shiftId, setShiftId] = useState(''); const [busy, setBusy] = useState(false); const [error, setError] = useState('');
  const load = useCallback(() => Promise.all([api(`/schedule?month=${month}`), api('/shifts')]).then(([d, s]) => { setData(d); setShifts(s); setError(''); }).catch((e) => setError(e.message)), [month]);
  useEffect(() => { load(); }, [load]);
  const first = new Date(`${month}-01T12:00:00`); const offset = (first.getDay() + 6) % 7; const numDays = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate(); const cells = Array.from({ length: Math.ceil((offset + numDays) / 7) * 7 }, (_, index) => index - offset + 1);
  const assignments = useMemo(() => new Map(data.assignments.map((a) => [`${a.analyst_id}:${String(a.work_date).slice(0, 10)}`, a])), [data.assignments]);
  async function save() { setBusy(true); try { await api('/schedule', { method: 'PUT', csrf: window.__tcCsrf, body: { analystId: selected.analyst.id, date: selected.date, shiftTemplateId: shiftId === 'off' ? null : Number(shiftId), isDayOff: shiftId === 'off' } }); setSelected(null); notify('Escala diária atualizada. A cópia das regras deste dia foi preservada.'); await load(); } catch (e) { notify(e.message); } finally { setBusy(false); } }
  const move = (delta) => { const [y, m] = month.split('-').map(Number); const d = new Date(y, m - 1 + delta, 1); setMonth(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`); };
  return <><PageHeading eyebrow="Planejamento individual" title="Calendário de escalas" subtitle="Clique em uma pessoa e em um dia para atribuir uma escala ou folga. Cada alteração vale para uma única data."><div className="toolbar" style={{ margin: 0 }}><Button onClick={() => move(-1)} aria-label="Mês anterior"><ChevronLeft size={15} /></Button><strong style={{ fontSize: 12 }}>{new Intl.DateTimeFormat('pt-BR', { month: 'long', year: 'numeric' }).format(first)}</strong><Button onClick={() => move(1)} aria-label="Próximo mês"><ChevronRight size={15} /></Button></div></PageHeading>{error && <div className="notice">{error}</div>}<section className="surface section-card"><div className="calendar-grid">{['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom'].map((day) => <div className="calendar-day" key={day} style={{ minHeight: 32, background: 'var(--canvas)', fontWeight: 600 }}>{day}</div>)}{cells.map((day, index) => { const inMonth = day >= 1 && day <= numDays; const date = inMonth ? `${month}-${String(day).padStart(2, '0')}` : ''; return <div className="calendar-day" key={index} style={{ opacity: inMonth ? 1 : .35 }}><div className="calendar-day-head">{inMonth ? day : ''}</div>{inMonth && data.analysts.map((analyst) => { const assignment = assignments.get(`${analyst.id}:${date}`); return <button key={analyst.id} className="calendar-assignment" title={`${analyst.name} · ${assignment?.is_day_off ? 'Folga' : shiftLabel(assignment?.shift_snapshot)}`} onClick={() => { setSelected({ analyst, date, assignment }); setShiftId(assignment?.is_day_off ? 'off' : String(assignment?.shift_template_id || '')); }}>{analyst.name.split(' ')[0]}: {assignment?.is_day_off ? 'Folga' : assignment?.shift_snapshot?.slug?.replace('escala-', 'E') || 'Definir'}</button>; })}</div>; })}</div></section>{selected && <Modal title={`Escala · ${selected.analyst.name}`} description={`${prettyDate(selected.date)}. A alteração aplica-se apenas a esta pessoa e data.`} onClose={() => setSelected(null)} onSubmit={save} busy={busy}><div className="field"><label>Escala ou folga</label><select className="select" value={shiftId} onChange={(e) => setShiftId(e.target.value)}><option value="">Selecione uma escala</option>{shifts.map((shift) => <option value={shift.id} key={shift.id}>{shift.name} · {shift.startTime}–{shift.endTime}</option>)}<option value="off">Folga / sem expediente</option></select></div></Modal>}</>;
}

function Shifts({ notify }) {
  const [shifts, setShifts] = useState([]); const [error, setError] = useState(''); const [editing, setEditing] = useState(null); const [busy, setBusy] = useState(false);
  const load = useCallback(() => api('/shifts').then(setShifts).catch((e) => setError(e.message)), []); useEffect(() => { load(); }, [load]);
  function changeBreak(index, field, value) { setEditing((old) => ({ ...old, breaks: old.breaks.map((item, i) => i === index ? { ...item, [field]: field === 'plannedMinutes' ? Number(value) : value } : item) })); }
  async function save() { setBusy(true); try { await api(`/shifts/${editing.id}`, { method: 'PATCH', csrf: window.__tcCsrf, body: { name: editing.name, startTime: editing.startTime, endTime: editing.endTime, breaks: editing.breaks } }); setEditing(null); notify('Modelo atualizado. Dias já atribuídos mantêm sua cópia histórica.'); await load(); } catch (e) { notify(e.message); } finally { setBusy(false); } }
  return <><PageHeading eyebrow="Modelos reutilizáveis" title="Escalas" subtitle="Edite os três modelos. Datas previamente atribuídas conservam uma cópia das regras aplicáveis naquele momento." />{error && <div className="notice">{error}</div>}<div className="content-grid" style={{ gridTemplateColumns: 'repeat(3,minmax(0,1fr))' }}>{shifts.map((shift) => <section className="surface section-card" key={shift.id}><div className="section-title"><div><h2>{shift.name}</h2><p>{shift.startTime} – {shift.endTime}</p></div><Clock3 size={16} color="var(--accent)" /></div><div className="stack">{shift.breaks.map((item) => <div key={item.key} style={{ display: 'flex', justifyContent: 'space-between', gap: 8, fontSize: 12 }}><span>{item.label}</span><strong>{item.plannedMinutes} min</strong></div>)}</div><Button style={{ marginTop: 18 }} onClick={() => setEditing(structuredClone(shift))}>Editar modelo</Button></section>)}</div>{editing && <Modal title={`Editar ${editing.name}`} description="As cópias de regras já atribuídas a uma data não serão atualizadas." onClose={() => setEditing(null)} onSubmit={save} busy={busy}><div className="stack"><div className="field"><label>Nome</label><input className="input" value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} /></div><div className="toolbar"><div className="field"><label>Entrada</label><input type="time" className="input" value={editing.startTime} onChange={(e) => setEditing({ ...editing, startTime: e.target.value })} /></div><div className="field"><label>Saída</label><input type="time" className="input" value={editing.endTime} onChange={(e) => setEditing({ ...editing, endTime: e.target.value })} /></div></div>{editing.breaks.map((item, i) => <div className="toolbar" key={item.key}><div className="field" style={{ flex: 1 }}><label>{item.label} · previsto (minutos)</label><input type="number" className="input" min="0" max="240" value={item.plannedMinutes} onChange={(e) => changeBreak(i, 'plannedMinutes', e.target.value)} /></div></div>)}</div></Modal>}</>;
}

function Reports({ notify, history }) {
  const [analysts, setAnalysts] = useState([]); const [analystId, setAnalystId] = useState(''); const [from, setFrom] = useState(`${monthNow()}-01`); const [to, setTo] = useState(today()); const [type, setType] = useState(''); const [items, setItems] = useState([]); const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  useEffect(() => { api('/analysts').then(setAnalysts).catch((e) => setError(e.message)); }, []);
  const query = () => new URLSearchParams({ ...(analystId ? { analystId } : {}), ...(from ? { from } : {}), ...(to ? { to } : {}), ...(type ? { type } : {}) }).toString();
  const load = useCallback(() => { setBusy(true); api(`/reports?${query()}`).then((result) => { setItems(result.items); setError(''); }).catch((e) => setError(e.message)).finally(() => setBusy(false)); }, [analystId, from, to, type]); useEffect(() => { load(); }, [load]);
  const total = items.reduce((sum, item) => sum + Number(item.amount_minutes), 0);
  const exportRows = items.map((item) => ({ Analista: item.analyst_name, Data: String(item.occurred_on).slice(0, 10), Tipo: movementLabels[item.movement_type] || item.movement_type, 'Minutos': Number(item.amount_minutes), 'Saldo anterior': Number(item.balance_before), 'Saldo atualizado': Number(item.balance_after), Motivo: item.reason }));
  async function excel() { const { default: ExcelJS } = await import('exceljs'); const book = new ExcelJS.Workbook(); const sheet = book.addWorksheet('Time Control'); const headers = Object.keys(exportRows[0] || { Analista: '', Data: '', Tipo: '', Minutos: 0, 'Saldo anterior': 0, 'Saldo atualizado': 0, Motivo: '' }); sheet.addRow(headers); for (const row of exportRows) sheet.addRow(headers.map((header) => neutralizeSpreadsheetText(row[header]))); sheet.getRow(1).font = { bold: true }; sheet.views = [{ state: 'frozen', ySplit: 1 }]; const bytes = await book.xlsx.writeBuffer(); const blob = new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }); const url = URL.createObjectURL(blob); const link = document.createElement('a'); link.href = url; link.download = 'time-control-relatorio.xlsx'; link.click(); URL.revokeObjectURL(url); }
  async function pdf() { const [{ jsPDF }, { default: autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')]); const doc = new jsPDF({ orientation: 'landscape' }); doc.setFontSize(16); doc.text('Time Control · Relatório', 14, 16); doc.setFontSize(9); doc.text(`Período: ${from || 'início'} a ${to || 'hoje'} · Gerado em ${new Date().toLocaleString('pt-BR')}`, 14, 23); autoTable(doc, { startY: 29, head: [['Analista', 'Data', 'Tipo', 'Minutos', 'Saldo anterior', 'Saldo atualizado', 'Motivo']], body: exportRows.map((item) => [item.Analista, item.Data, item.Tipo, item.Minutos, item['Saldo anterior'], item['Saldo atualizado'], item.Motivo]), styles: { fontSize: 8 } }); doc.save('time-control-relatorio.pdf'); }
  return <><PageHeading eyebrow={history ? 'Rastreabilidade financeira' : 'Consulta e exportação'} title={history ? 'Histórico' : 'Relatórios'} subtitle={history ? 'Movimentações imutáveis; uma correção é registrada por lançamento compensatório.' : 'Filtre os lançamentos registrados e exporte o conjunto que está na tela.'}><Button onClick={() => window.print()}><FileText size={14} /> Imprimir</Button></PageHeading><section className="surface section-card"><div className="toolbar"><div className="field"><label>Analista</label><select className="select" value={analystId} onChange={(e) => setAnalystId(e.target.value)}><option value="">Todos</option>{analysts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></div><div className="field"><label>Data inicial</label><input type="date" className="input" value={from} onChange={(e) => setFrom(e.target.value)} /></div><div className="field"><label>Data final</label><input type="date" className="input" value={to} onChange={(e) => setTo(e.target.value)} /></div><div className="field"><label>Tipo de movimentação</label><select className="select" value={type} onChange={(e) => setType(e.target.value)}><option value="">Todos</option>{Object.entries(movementLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></div><Button onClick={load}><Search size={13} /> Aplicar filtros</Button><div style={{ flex: 1 }} /><Button onClick={excel} disabled={!items.length}><FileSpreadsheet size={14} /> Excel</Button><Button onClick={pdf} disabled={!items.length}><Download size={14} /> PDF</Button></div>{error && <div className="notice">{error}</div>}<div className="section-title"><div><h2>Movimentações</h2><p>{items.length} registro(s) · saldo líquido no período: {minutesLabel(total)} {busy ? '· atualizando…' : ''}</p></div></div><div className="table-wrap"><table className="data-table"><thead><tr><th>Analista</th><th>Data</th><th>Tipo</th><th>Minutos</th><th>Saldo anterior</th><th>Saldo atualizado</th><th>Motivo</th></tr></thead><tbody>{items.map((item) => <tr key={item.id}><td>{item.analyst_name}</td><td>{prettyDate(String(item.occurred_on).slice(0, 10))}</td><td>{movementLabels[item.movement_type] || item.movement_type}</td><td className={`number ${item.amount_minutes < 0 ? 'negative' : 'positive'}`}>{minutesLabel(item.amount_minutes)}</td><td className="number">{minutesLabel(item.balance_before)}</td><td className="number">{minutesLabel(item.balance_after)}</td><td style={{ whiteSpace: 'normal', maxWidth: 300 }}>{item.reason}</td></tr>)}</tbody></table>{!items.length && !busy && <div className="empty">Nenhum registro financeiro corresponde aos filtros selecionados.</div>}</div></section></>;
}

function Personalization({ mode, setMode, theme, setTheme, accentColor, setAccentColor, animations, setAnimations, snow, setSnow, decorationIntensity, setDecorationIntensity, notify }) {
  const [busy, setBusy] = useState(false);
  async function save() {
    setBusy(true);
    const settings = { colorMode: mode, theme, animations, decorationIntensity: Number(decorationIntensity), snow, accentColor };
    try { await api('/settings/appearance', { method: 'PUT', csrf: window.__tcCsrf, body: settings }); notify('Personalização salva e aplicada.'); }
    catch (e) { notify(e.message); }
    finally { setBusy(false); }
  }
  return <><PageHeading eyebrow="Aparência" title="Personalização" subtitle="As alterações visuais são aplicadas imediatamente e salvas para os próximos acessos."><Button tone="primary" onClick={save} disabled={busy}><Check size={14} /> {busy ? 'Salvando…' : 'Salvar preferências'}</Button></PageHeading><div className="content-grid"><section className="surface section-card"><div className="section-title"><div><h2>Modo de exibição</h2><p>Preferência aplicada imediatamente neste navegador.</p></div><Palette size={17} color="var(--accent)" /></div><div className="toolbar"><Button tone={mode === 'light' ? 'primary' : ''} onClick={() => setMode('light')}><Sun size={14} /> Claro</Button><Button tone={mode === 'dark' ? 'primary' : ''} onClick={() => setMode('dark')}><Moon size={14} /> Escuro</Button></div><div className="divider" /><div className="field"><label htmlFor="appearance-theme">Tema comemorativo</label><select id="appearance-theme" className="select" value={theme} onChange={(e) => setTheme(e.target.value)}>{Object.entries(themeLabels).map(([key, label]) => <option value={key} key={key}>{label}</option>)}</select></div><div className="field" style={{ marginTop: 13 }}><label htmlFor="appearance-accent">Cor de destaque</label><input id="appearance-accent" className="input" type="color" value={accentColor} onChange={(e) => setAccentColor(e.target.value)} style={{ width: 90, padding: 4 }} /></div></section><section className="surface section-card"><div className="section-title"><div><h2>Movimento e decoração</h2><p>As opções não substituem contraste e legibilidade.</p></div></div><div className="stack"><label style={{ display: 'flex', gap: 9, alignItems: 'center', fontSize: 12 }}><input type="checkbox" checked={animations} onChange={(e) => setAnimations(e.target.checked)} /> Ativar animações suaves</label><label style={{ display: 'flex', gap: 9, alignItems: 'center', fontSize: 12 }}><input type="checkbox" checked={snow} onChange={(e) => setSnow(e.target.checked)} /> Ativar efeito de neve (apenas tema Natal)</label><div className="field"><label htmlFor="decoration-intensity">Intensidade das decorações · {decorationIntensity}%</label><input id="decoration-intensity" type="range" min="0" max="100" value={decorationIntensity} onChange={(e) => setDecorationIntensity(Number(e.target.value))} /></div></div><div className="notice info" style={{ marginTop: 20 }}>A neve aparece quando o tema Natal está selecionado. As preferências são salvas no servidor e carregadas nos próximos acessos.</div></section></div></>;
}

function SettingsPage({ notify, refresh, setRefresh }) {
  const [rules, setRules] = useState(null); const [backupRuns, setBackupRuns] = useState([]); const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  useEffect(() => { Promise.all([api('/settings'), api('/backup-runs')]).then(([data, backups]) => { setRules(data.calculation_rules); setBackupRuns(backups.items); }).catch((e) => setError(e.message)); }, [refresh]);
  async function save() { setBusy(true); try { const distribution = parseWeeklyDistribution(rules.weeklyDistribution); const result = await api('/settings/calculation_rules', { method: 'PUT', csrf: window.__tcCsrf, body: { ...rules, weeklyTargetMinutes: Number(rules.weeklyTargetMinutes), dayMinutes: Number(rules.dayMinutes), weeklyDistribution: distribution } }); setRules(result); notify('Parâmetros de cálculo salvos.'); setRefresh((v) => v + 1); } catch (e) { notify(e.message); } finally { setBusy(false); } }
  return <><PageHeading eyebrow="Regras e operação" title="Configurações" subtitle="Parâmetros de cálculo não compensam divergências de forma artificial. Ajuste e revise os exemplos antes da operação real." /><div className="content-grid"><section className="surface section-card"><div className="section-title"><div><h2>Banco de horas e jornada</h2><p>Valores internos em minutos inteiros.</p></div><Settings size={17} color="var(--accent)" /></div>{error && <div className="notice">{error}</div>}{rules && <div className="stack"><div className="field"><label>Meta semanal (minutos; reservada, ainda não afeta cálculos)</label><input type="number" className="input" value={rules.weeklyTargetMinutes} onChange={(e) => setRules({ ...rules, weeklyTargetMinutes: e.target.value })} /></div><div className="field"><label>Valor de um dia (minutos; 7h30 = 450)</label><input type="number" className="input" value={rules.dayMinutes} onChange={(e) => setRules({ ...rules, dayMinutes: e.target.value })} /></div><div className="field"><label>Distribuição semanal em JSON (reservada, ainda não afeta cálculos)</label><textarea className="textarea" value={typeof rules.weeklyDistribution === 'string' ? rules.weeklyDistribution : JSON.stringify(rules.weeklyDistribution, null, 2)} onChange={(e) => setRules({ ...rules, weeklyDistribution: e.target.value })} /></div><div className="divider" /><label style={{ fontSize: 12 }}><input type="checkbox" checked={rules.creditUnusedBreaks} onChange={(e) => setRules({ ...rules, creditUnusedBreaks: e.target.checked })} /> Creditar intervalos não utilizados/reduzidos</label><label style={{ fontSize: 12 }}><input type="checkbox" checked={rules.debitLongBreaks} onChange={(e) => setRules({ ...rules, debitLongBreaks: e.target.checked })} /> Debitar intervalos acima do previsto</label><label style={{ fontSize: 12 }}><input type="checkbox" checked={rules.debitLateArrival} onChange={(e) => setRules({ ...rules, debitLateArrival: e.target.checked })} /> Debitar atraso na entrada</label><label style={{ fontSize: 12 }}><input type="checkbox" checked={rules.creditEarlyStart} onChange={(e) => setRules({ ...rules, creditEarlyStart: e.target.checked })} /> Creditar entrada antecipada</label><label style={{ fontSize: 12 }}><input type="checkbox" checked={rules.creditAfterScheduledEnd} onChange={(e) => setRules({ ...rules, creditAfterScheduledEnd: e.target.checked })} /> Creditar trabalho após a saída prevista</label><label style={{ fontSize: 12 }}><input type="checkbox" checked={rules.debitEarlyDeparture} onChange={(e) => setRules({ ...rules, debitEarlyDeparture: e.target.checked })} /> Debitar saída antecipada</label><Button tone="primary" onClick={save} disabled={busy}><Check size={14} /> {busy ? 'Salvando…' : 'Salvar regras'}</Button></div>}<div className="notice info" style={{ marginTop: 18 }}>Exemplos da configuração inicial: Escala 1 equivale a 480 min líquidos; Escalas 2 e 3 a 450 min. Meta semanal: 2520 min; dia bancário: 450 min. A diferença não gera ajuste automático.</div></section><section className="surface section-card"><div className="section-title"><div><h2>Backups</h2><p>Estado real do serviço de cópias externas.</p></div><RefreshCw size={17} color="var(--accent)" /></div><div className="notice info">Nenhum backup foi confirmado nesta sessão. O Cron do Render e o bucket privado precisam ser configurados e testados; disco local efêmero não é backup.</div>{backupRuns.length ? <div className="table-wrap"><table className="data-table"><thead><tr><th>Início</th><th>Estado</th><th>Tamanho</th><th>Resultado</th></tr></thead><tbody>{backupRuns.map((run) => <tr key={run.id}><td>{new Date(run.started_at).toLocaleString('pt-BR')}</td><td><Badge tone={run.status === 'succeeded' ? 'ok' : run.status === 'failed' ? 'error' : ''}>{run.status === 'expired' ? 'Expirado' : run.status}</Badge></td><td>{run.size_bytes ? `${(Number(run.size_bytes) / 1048576).toFixed(2)} MB` : '—'}</td><td style={{ whiteSpace: 'normal' }}>{run.message || run.object_key || '—'}</td></tr>)}</tbody></table></div> : <div className="empty"><strong>Sem execuções consultáveis</strong>A listagem de execuções do Cron estará disponível após conectar o armazenamento privado.</div>}<p className="text-muted" style={{ fontSize: 11 }}>Retenção planejada: 30 dias, condicionada ao ciclo de vida do bucket. Consulte a documentação de restauração antes de usar cópias.</p></section></div></>;
}

export default App;
