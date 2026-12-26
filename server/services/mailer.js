const tls = require('node:tls');

function isSmtpConfigured() {
  const u = process.env.SMTP_USER;
  const p = process.env.SMTP_PASS;
  return Boolean(u && p && u !== 'CHANGE_ME' && p !== 'CHANGE_ME');
}

function sendMail({ to, subject, text }) {
  if (!isSmtpConfigured() || !to || to === 'CHANGE_ME') return Promise.resolve(false);
  const host = process.env.SMTP_HOST || 'smtp.gmail.com';
  const port = Number(process.env.SMTP_PORT || 465);
  const user = process.env.SMTP_USER;
  const pass = process.env.SMTP_PASS;

  return new Promise((resolve) => {
    const socket = tls.connect({ host, port, rejectUnauthorized: true }, () => {
      let stage = 0;
      let buf = '';
      const send = (line) => socket.write(`${line}\r\n`);
      socket.on('data', (chunk) => {
        buf += chunk.toString('utf8');
        if (stage === 0 && buf.includes('220 ')) { stage = 1; buf = ''; send('EHLO mizak.local'); }
        else if (stage === 1 && buf.includes('250 ')) { stage = 2; buf = ''; send('AUTH LOGIN'); }
        else if (stage === 2 && buf.includes('334 ')) { stage = 3; buf = ''; send(Buffer.from(user).toString('base64')); }
        else if (stage === 3 && buf.includes('334 ')) { stage = 4; buf = ''; send(Buffer.from(pass).toString('base64')); }
        else if (stage === 4 && buf.includes('235 ')) { stage = 5; buf = ''; send(`MAIL FROM:<${user}>`); }
        else if (stage === 5 && buf.includes('250 ')) { stage = 6; buf = ''; send(`RCPT TO:<${to}>`); }
        else if (stage === 6 && buf.includes('250 ')) { stage = 7; buf = ''; send('DATA'); }
        else if (stage === 7 && buf.includes('354 ')) {
          stage = 8;
          buf = '';
          const msg = [
            `From: "Mizak Service" <${user}>`,
            `To: <${to}>`,
            `Subject: ${subject}`,
            'Content-Type: text/plain; charset=UTF-8',
            '',
            text,
            '.',
          ].join('\r\n');
          send(msg);
        } else if (stage === 8 && buf.includes('250 ')) {
          send('QUIT');
          resolve(true);
        } else if (/^[45]\d\d /.test(buf)) {
          socket.destroy();
          resolve(false);
        }
      });
    });
    socket.on('error', () => resolve(false));
    socket.setTimeout(10000, () => { socket.destroy(); resolve(false); });
  });
}

module.exports = { sendMail, isSmtpConfigured };
