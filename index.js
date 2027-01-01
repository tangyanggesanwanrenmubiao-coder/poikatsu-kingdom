const { Client, GatewayIntentBits, REST, Routes, SlashCommandBuilder, EmbedBuilder } = require('discord.js');
const express = require('express');
const fs = require('fs');

const TOKEN = process.env.DISCORD_TOKEN;
const CLIENT_ID = process.env.CLIENT_ID || '1588345304586133677';
const PORT = process.env.PORT || 3000;
if (!TOKEN || !TOKEN.trim()) {
  console.error('DISCORD_TOKEN is missing or empty. Set it in Render Environment.');
  process.exit(1);
}

const DATA_FILE = './data.json';
let db = { users: {}, exchanges: [] };
try {
  if (fs.existsSync(DATA_FILE)) db = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
} catch (e) {
  console.error('Could not read data file:', e);
}
function save() { fs.writeFileSync(DATA_FILE, JSON.stringify(db, null, 2)); }
function profile(id) { return db.users[id] ||= { points: 0, lastDaily: 0, missions: [] }; }

const commands = [
  new SlashCommandBuilder().setName('daily').setDescription('1日1回ポイントを獲得'),
  new SlashCommandBuilder().setName('point').setDescription('ポイント残高を確認'),
  new SlashCommandBuilder().setName('mission').setDescription('ミッション一覧を表示'),
  new SlashCommandBuilder().setName('ranking').setDescription('ポイントランキングを表示'),
  new SlashCommandBuilder().setName('exchange').setDescription('選べるPayの交換申請').addIntegerOption(o => o.setName('points').setDescription('交換するポイント数').setRequired(true).addChoices({ name: '500ポイント', value: 500 }, { name: '1500ポイント', value: 1500 }, { name: '5000ポイント', value: 5000 })),
  new SlashCommandBuilder().setName('help').setDescription('使い方を表示')
].map(c => c.toJSON());

const client = new Client({ intents: [GatewayIntentBits.Guilds] });

client.once('ready', async () => {
  console.log('DISCORD_LOGIN_SUCCESS: ' + client.user.tag);
  try {
    const rest = new REST({ version: '10' }).setToken(TOKEN);
    await rest.put(Routes.applicationCommands(CLIENT_ID), { body: commands });
    console.log('SLASH_COMMANDS_REGISTERED: ' + commands.map(c => '/' + c.name).join(', '));
  } catch (e) {
    console.error('SLASH_COMMAND_REGISTRATION_FAILED:', e);
  }
});

client.on('error', e => console.error('DISCORD_CLIENT_ERROR:', e));
client.on('warn', m => console.warn('DISCORD_WARN:', m));
client.on('shardError', e => console.error('DISCORD_SHARD_ERROR:', e));
client.on('shardReady', id => console.log('DISCORD_SHARD_READY:', id));
client.on('shardReconnecting', id => console.warn('DISCORD_SHARD_RECONNECTING:', id));
client.on('shardDisconnect', (event, id) => console.warn('DISCORD_SHARD_DISCONNECT:', id, event && event.code, event && event.reason));

client.on('interactionCreate', async i => {
  if (!i.isChatInputCommand()) return;
  const p = profile(i.user.id);
  if (i.commandName === 'daily') {
    const now = Date.now(), day = 86400000;
    if (now - p.lastDaily < day) return i.reply({ content: '今日は受け取り済みだよ。また明日！', ephemeral: true });
    p.lastDaily = now; p.points += 100; save();
    return i.reply('🎉 デイリーボーナス +100pt！現在 **' + p.points + 'pt**');
  }
  if (i.commandName === 'point') return i.reply('💰 <@' + i.user.id + '> の残高：**' + p.points + 'pt**');
  if (i.commandName === 'mission') return i.reply({ embeds: [new EmbedBuilder().setTitle('📋 ミッション').setDescription('毎日 /daily を実行：100pt\nミッションは今後追加予定だよ！')] });
  if (i.commandName === 'ranking') {
    const top = Object.entries(db.users).sort((a, b) => b[1].points - a[1].points).slice(0, 10);
    const lines = top.map(([id, u], n) => '**' + (n + 1) + '.** <@' + id + '> — ' + u.points + 'pt');
    return i.reply({ embeds: [new EmbedBuilder().setTitle('🏆 ポイントランキング').setDescription(lines.join('\n') || 'まだランキングはありません')] });
  }
  if (i.commandName === 'exchange') {
    const amount = i.options.getInteger('points');
    if (p.points < amount) return i.reply({ content: 'ポイントが足りないよ。/point で確認してね。', ephemeral: true });
    p.points -= amount;
    db.exchanges.push({ userId: i.user.id, points: amount, status: 'pending', createdAt: new Date().toISOString() }); save();
    return i.reply({ content: '📨 交換申請を受け付けたよ（' + amount + 'pt）。現在は仮受付で、選べるPayはまだ発行されません。運営が確認後に案内します。', ephemeral: true });
  }
  if (i.commandName === 'help') return i.reply('👑 **ポイ活王国の使い方**\n/daily：毎日100pt\n/point：残高確認\n/mission：ミッション\n/ranking：ランキング\n/exchange：交換申請（現在は仮受付）');
});

const app = express();
app.get('/', (_, res) => res.status(200).send('Poikatsu Kingdom bot health endpoint is running.'));
app.listen(PORT, () => console.log('HEALTH_SERVER_READY on port ' + PORT));

console.log('DISCORD_LOGIN_ATTEMPT_START tokenPresent=' + Boolean(TOKEN) + ' clientId=' + CLIENT_ID);
const loginWatchdog = setTimeout(() => {
  console.error('DISCORD_LOGIN_TIMEOUT: no ready event within 60 seconds; wsStatus=' + client.ws.status);
  process.exit(1);
}, 60000);
// Diagnose Discord API reachability separately from the Gateway connection.
(async () => {
  try {
    const response = await fetch('https://discord.com/api/v10/gateway/bot', {
      headers: { Authorization: 'Bot ' + TOKEN },
      signal: AbortSignal.timeout(15000)
    });
    console.log('DISCORD_GATEWAY_API_CHECK: HTTP ' + response.status);
    if (!response.ok) {
      const body = await response.text();
      console.error('DISCORD_GATEWAY_API_REJECTED: HTTP ' + response.status + ' ' + body.slice(0, 300));
    }
  } catch (e) {
    console.error('DISCORD_GATEWAY_API_CHECK_FAILED:', e && e.message ? e.message : e);
  }
  client.login(TOKEN).then(() => {
    console.log('DISCORD_LOGIN_REQUEST_ACCEPTED');
  }).catch(e => {
    clearTimeout(loginWatchdog);
    console.error('DISCORD_LOGIN_FAILED:', e && e.message ? e.message : e);
    process.exit(1);
  });
})();
