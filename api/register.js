const CLIENT_ID = process.env.CLIENT_ID || '1588345304586133677';
const TOKEN = process.env.DISCORD_TOKEN;
const commands = [
  { name: 'daily', description: '1日1回ポイントを獲得' },
  { name: 'point', description: 'ポイント残高を確認' },
  { name: 'mission', description: 'ミッション一覧を表示' },
  { name: 'ranking', description: 'ポイントランキングを表示' },
  { name: 'exchange', description: '選べるPayの交換申請', options: [{ type: 4, name: 'points', description: '交換するポイント数', required: true, choices: [{ name: '500ポイント', value: 500 }, { name: '1500ポイント', value: 1500 }, { name: '5000ポイント', value: 5000 }] }] },
  { name: 'help', description: '使い方を表示' }
];
module.exports = async function handler(req, res) {
  if (req.method !== 'GET') return res.status(405).send('Method Not Allowed');
  if (!TOKEN) return res.status(500).send('DISCORD_TOKEN is not configured');
  try {
    const response = await fetch('https://discord.com/api/v10/applications/' + CLIENT_ID + '/commands', {
      method: 'PUT',
      headers: { Authorization: 'Bot ' + TOKEN, 'Content-Type': 'application/json' },
      body: JSON.stringify(commands)
    });
    const body = await response.text();
    if (!response.ok) return res.status(502).send('Discord API error ' + response.status + ': ' + body.slice(0, 300));
    return res.status(200).json({ ok: true, commands: commands.map(c => '/' + c.name) });
  } catch (e) {
    return res.status(500).send('Registration failed: ' + e.message);
  }
};
