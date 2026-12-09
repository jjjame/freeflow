import { createInterface } from 'node:readline/promises';
import { createAdminAccount, setAdminDisabled, setAdminPassword } from '../admin';
import { loadConfig } from '../config';

async function readPassword(prompt: string): Promise<string> {
  if (!process.stdin.isTTY) {
    const input = createInterface({ input: process.stdin });
    const answer = await input.question('');
    input.close();
    return answer.trimEnd();
  }
  process.stdout.write(prompt);
  process.stdin.setRawMode(true);
  process.stdin.resume();
  process.stdin.setEncoding('utf8');
  return new Promise((resolve) => {
    let value = '';
    const cleanup = () => {
      process.stdin.setRawMode(false);
      process.stdin.pause();
      process.stdin.off('data', onData);
    };
    const onData = (chunk: string) => {
      for (const character of chunk) {
        if (character === '\u0003') {
          cleanup();
          process.stdout.write('\n');
          process.exit(130);
        }
        if (character === '\r' || character === '\n') {
          cleanup();
          process.stdout.write('\n');
          resolve(value);
          return;
        }
        if (character === '\u007f' || character === '\b') {
          value = value.slice(0, -1);
        } else {
          value += character;
        }
      }
    };
    process.stdin.on('data', onData);
  });
}

const [command, email] = process.argv.slice(2);
if (!command || !email) {
  console.error('Usage: admin-cli <create|password|disable> <email>');
  process.exit(1);
}

const config = loadConfig('seed', process.env);

if (command === 'create') {
  const password = await readPassword('Password: ');
  const account = await createAdminAccount(
    config.databaseUrl,
    { email, password },
    config.databaseSsl,
  );
  console.log(`Created admin ${account.email}`);
} else if (command === 'password') {
  const password = await readPassword('New password: ');
  await setAdminPassword(config.databaseUrl, email, password, config.databaseSsl);
  console.log(`Updated password for ${email}`);
} else if (command === 'disable') {
  await setAdminDisabled(config.databaseUrl, email, true, config.databaseSsl);
  console.log(`Disabled admin ${email}`);
} else {
  console.error('Usage: admin-cli <create|password|disable> <email>');
  process.exit(1);
}
