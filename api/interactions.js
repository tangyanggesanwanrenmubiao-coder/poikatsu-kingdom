const nacl = require('tweetnacl');

const CLIENT_ID = process.env.CLIENT_ID || '1588345304586133677';
const PUBLIC_KEY = process.env.DISCORD_PUBLIC_KEY;
const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

const commands = [
  { name: 'daily', description: '1日1回ポイントを獲得' },
  { name: 'point', description: 'ポイント残高を確認' },
  { name: 'mission', description: 'ミッション一覧を表示' },
  { name: 'ranking', description: 'ポイントランキングを表示' },
  { name: 'exchange', description: '選べるPayの交換申請', options: [{ type: 4, name: 'points', description: '交換するポイント数', required: true, choices: [{ name: '500ポイント', value: 500 }, { name: '1500ポイント', value: 1500 }, { name: '5000ポイント', value: 5000 }] }] },
  { name: 'help', description: '使い方を表示' }
];

function reply(content, ephemeral = false) {
  return { type: 4, data: { content, ...(ephemeral ? { flags: 64 } : {}) } };
}
async function db(path, options = {}) {
  if (!SUPABASE_URL || !SUPABASE_KEY) throw new Error('Supabase environment variables are missing');
  const res = await fetch(SUPABASE_URL + '/rest/v1/' + path, {
    ...options,
    headers: {
      apikey: SUPABASE_KEY,
      Authorization: 'Bearer ' + SUPABASE_KEY,
      'Content-Type': 'application/json',
      Prefer: options.prefer || 'return=representation',
      ...(options.headers || {})
    }
  });
  const body = await res.text();
  if (!res.ok) throw new Error('Supabase ' + res.status + ': ' + body.slice(0, 300));
  return body ? JSON.parse(body) : [];
}
async function account(userId) {
  const rows = await db('point_accounts?discord_user_id=eq.' + encodeURIComponent(userId) + '&select=*');
  if (rows.length) return rows[0];
  const created = await db('point_accounts', { method: 'POST', body: JSON.stringify({ discord_user_id: userId, balance: 0 }) });
  return created[0];
}
async function handle(interaction) {
  const name = interaction.data && interaction.data.name;
  const userId = interaction.member?.user?.id || interaction.user?.id;
  if (!userId) return reply('ユーザー情報を取得できませんでした。', true);
  try {
    if (name === 'daily') {
      const p = await account(userId);
      const now = new Date();
      if (p.last_daily_at && now.getTime() - new Date(p.last_daily_at).getTime() < 86400000) {
        return reply('今日は受け取り済みだよ。また明日！', true);
      }
      const updated = await db('point_accounts?discord_user_id=eq.' + encodeURIComponent(userId), {
        method: 'PATCH',
        body: JSON.stringify({ balance: Number(p.balance) + 100, last_daily_at: now.toISOString(), updated_at: now.toISOString() })
      });
      const balance = updated[0]?.balance ?? Number(p.balance) + 100;
      return reply('🎉 デイリーボーナス +100pt！現在 **' + balance + 'pt**');
    }
    if (name === 'point') {
      const p = await account(userId);
      return reply('💰 <@' + userId + '> の残高：**' + p.balance + 'pt**');
    }
    if (name === 'mission') return reply('📋 **ミッション**\n毎日 /daily を実行：100pt\nミッションは今後追加予定だよ！');
    if (name === 'ranking') {
      const rows = await db('point_accounts?select=discord_user_id,balance&order=balance.desc&limit=10');
      const lines = rows.map((p, i) => '**' + (i + 1) + '.** <@' + p.discord_user_id + '> — ' + p.balance + 'pt');
      return reply('🏆 **ポイントランキング**\n' + (lines.join('\n') || 'まだランキングはありません'));
    }
    if (name === 'exchange') {
      const amount = interaction.data.options?.find(x => x.name === 'points')?.value;
      if (![500, 1500, 5000].includes(amount)) return reply('交換ポイントを選び直してね。', true);
      const p = await account(userId);
      if (Number(p.balance) < amount) return reply('ポイントが足りないよ。/point で確認してね。', true);
      await db('point_accounts?discord_user_id=eq.' + encodeURIComponent(userId), {
        method: 'PATCH', body: JSON.stringify({ balance: Number(p.balance) - amount, updated_at: new Date().toISOString() })
      });
      await db('point_exchanges', { method: 'POST', body: JSON.stringify({ discord_user_id: userId, points: amount, reward_name: '選べるPay（手動確認待ち）', status: 'pending' }) });
      return reply('📨 交換申請を受け付けたよ（' + amount + 'pt）。現在は仮受付で、選べるPayは自動発行されません。運営が確認後に案内します。', true);
    }
    if (name === 'help') return reply('👑 **ポイ活王国の使い方**\n/daily：毎日100pt\n/point：残高確認\n/mission：ミッション\n/ranking：ランキング\n/exchange：交換申請（現在は仮受付）');
    return reply('このコマンドにはまだ対応していません。', true);
  } catch (e) {
    console.error('COMMAND_ERROR', e.message);
    return reply('処理中にエラーが発生しました。運営に連絡してください。', true);
  }
}

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).send('Method Not Allowed');
  if (!PUBLIC_KEY) return res.status(500).send('DISCORD_PUBLIC_KEY is not configured');
  let raw = '';
  try {
    for await (const chunk of req) raw += chunk;
    const signature = req.headers['x-signature-ed25519'];
    const timestamp = req.headers['x-signature-timestamp'];
    if (!signature || !timestamp || !nacl.sign.detached.verify(
      Buffer.from(timestamp + raw), Buffer.from(signature, 'hex'), Buffer.from(PUBLIC_KEY, 'hex')
    )) return res.status(401).send('Invalid request signature');
    const interaction = JSON.parse(raw);
    if (interaction.type === 1) return res.status(200).json({ type: 1 });
    if (interaction.type === 2) return res.status(200).json(await handle(interaction));
    return res.status(200).json(reply('未対応の操作です。', true));
  } catch (e) {
    console.error('INTERACTION_ERROR', e.message);
    return res.status(400).send('Bad Request');
  }
};
