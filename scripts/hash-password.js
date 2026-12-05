import bcrypt from 'bcryptjs';
import { stdin, stdout } from 'node:process';

if (!stdin.isTTY) throw new Error('Execute em um terminal interativo para que a senha não seja exibida.');
let password = '';
stdout.write('Senha do gerente (mínimo 8 caracteres; entrada oculta): ');
stdin.setRawMode(true); stdin.resume(); stdin.setEncoding('utf8');
const entered = await new Promise((resolve, reject) => {
  const onData = (chunk) => {
    for (const character of chunk) {
      if (character === '\u0003') { cleanup(); reject(new Error('Operação cancelada.')); return; }
      if (character === '\r' || character === '\n') { cleanup(); stdout.write('\n'); resolve(password); return; }
      if (character === '\u007f' || character === '\b') password = password.slice(0, -1);
      else if (character >= ' ') password += character;
    }
  };
  const cleanup = () => { stdin.removeListener('data', onData); stdin.setRawMode(false); };
  stdin.on('data', onData);
});
try {
  if (entered.length < 8) throw new Error('Use uma senha com pelo menos 8 caracteres.');
  console.log(await bcrypt.hash(entered, 12));
} finally { password = ''; }
