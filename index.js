
const http = require("http");
const {
  Client,
  GatewayIntentBits,
  REST,
  Routes,
  SlashCommandBuilder,
  Events
} = require("discord.js");

const { LavalinkManager } = require("lavalink-client");

const TOKEN = process.env.DISCORD_TOKEN;
const CLIENT_ID = process.env.CLIENT_ID;
const PORT = process.env.PORT || 3000;

const LAVALINK_HOST = process.env.LAVALINK_HOST;
const LAVALINK_PORT = Number(process.env.LAVALINK_PORT || 443);
const LAVALINK_PASSWORD = process.env.LAVALINK_PASSWORD;
const LAVALINK_SECURE = process.env.LAVALINK_SECURE === "true";

if (!TOKEN || !CLIENT_ID) {
  throw new Error("Configure DISCORD_TOKEN e CLIENT_ID.");
}

if (!LAVALINK_HOST || !LAVALINK_PASSWORD) {
  throw new Error("Configure as variáveis do Lavalink.");
}

// Servidor HTTP da hospedagem
const server = http.createServer((req, res) => {
  res.writeHead(200, { "Content-Type": "text/plain" });
  res.end("PecinhAzz bot online!");
});

server.listen(PORT, "0.0.0.0", () => {
  console.log(`Servidor HTTP ativo na porta ${PORT}`);
});

// Discord
const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildVoiceStates
  ]
});

// Lavalink
client.lavalink = new LavalinkManager({
  nodes: [
    {
      id: "PecinhAzz-Node",
      host: LAVALINK_HOST,
      port: LAVALINK_PORT,
      authorization: LAVALINK_PASSWORD,
      secure: LAVALINK_SECURE
    }
  ],

  sendToShard: (guildId, payload) => {
    const guild = client.guilds.cache.get(guildId);
    if (guild) guild.shard.send(payload);
  },

  autoSkip: true,

  playerOptions: {
    defaultSearchPlatform: "ytsearch",
    volumeDecrementer: 1
  }
});

// Comandos
const commands = [
  new SlashCommandBuilder()
    .setName("bypass")
    .setDescription("Verifica redirecionamentos HTTP")
    .addStringOption(option =>
      option.setName("link")
        .setDescription("Link para verificar")
        .setRequired(true)
    ),

  new SlashCommandBuilder()
    .setName("play")
    .setDescription("Pesquisa e toca uma música")
    .addStringOption(option =>
      option.setName("musica")
        .setDescription("Nome ou link da música")
        .setRequired(true)
    ),

  new SlashCommandBuilder()
    .setName("pause")
    .setDescription("Pausa a música"),

  new SlashCommandBuilder()
    .setName("resume")
    .setDescription("Continua a música"),

  new SlashCommandBuilder()
    .setName("skip")
    .setDescription("Pula a música atual"),

  new SlashCommandBuilder()
    .setName("stop")
    .setDescription("Para a música e limpa a fila"),

  new SlashCommandBuilder()
    .setName("volume")
    .setDescription("Altera o volume")
    .addIntegerOption(option =>
      option.setName("valor")
        .setDescription("Volume de 1 a 100")
        .setMinValue(1)
        .setMaxValue(100)
        .setRequired(true)
    ),

  new SlashCommandBuilder()
    .setName("queue")
    .setDescription("Mostra a fila de músicas")
].map(command => command.toJSON());

// Histórico para o bypass
async function resolveLink(input) {
  let current = new URL(input);
  const history = [];

  for (let i = 0; i < 10; i++) {
    if (!["http:", "https:"].includes(current.protocol)) {
      throw new Error("Somente HTTP e HTTPS são aceitos.");
    }

    const response = await fetch(current, {
      redirect: "manual",
      signal: AbortSignal.timeout(10000)
    });

    history.push(current.href);

    if (![301, 302, 303, 307, 308].includes(response.status)) {
      return { final: current.href, history };
    }

    const location = response.headers.get("location");
    if (!location) return { final: current.href, history };

    current = new URL(location, current);
  }

  throw new Error("Limite de redirecionamentos atingido.");
}

// Eventos Lavalink
client.lavalink.nodeManager.on("connect", node => {
  console.log(`Lavalink conectado: ${node.id}`);
});

client.lavalink.nodeManager.on("error", (node, error) => {
  console.error("Erro Lavalink:", error.message);
});

client.lavalink.on("trackStart", (player, track) => {
  console.log(`Tocando: ${track.info.title}`);
});

client.lavalink.on("trackError", (player, track, error) => {
  console.error("Erro na música:", error);
});

client.lavalink.on("queueEnd", player => {
  console.log("Fila finalizada.");
});

// Comunicação de voz com Lavalink
client.on("raw", data => {
  client.lavalink.sendRawData(data);
});

// Inicialização
client.once(Events.ClientReady, async readyClient => {
  console.log(`Conectado como ${readyClient.user.tag}`);

  try {
    await client.lavalink.init({
      id: readyClient.user.id,
      username: readyClient.user.username
    });

    console.log("Lavalink inicializado.");
  } catch (error) {
    console.error("Falha ao inicializar Lavalink:", error);
  }

  try {
    const rest = new REST({ version: "10" }).setToken(TOKEN);

    await rest.put(
      Routes.applicationCommands(CLIENT_ID),
      { body: commands }
    );

    console.log("Comandos registrados.");
  } catch (error) {
    console.error("Erro registrando comandos:", error);
  }
});

// Interações
client.on(Events.InteractionCreate, async interaction => {
  if (!interaction.isChatInputCommand()) return;

  const command = interaction.commandName;

  // BYPASS
  if (command === "bypass") {
    await interaction.deferReply({ ephemeral: true });

    try {
      const link = interaction.options.getString("link");

      if (!/^https?:\/\//i.test(link)) {
        throw new Error("Link HTTP ou HTTPS inválido.");
      }

      const result = await resolveLink(link);

      await interaction.editReply(
        `**Link final:**\n${result.final}\n\n` +
        `**Redirecionamentos:** ${result.history.length}`
      );
    } catch (error) {
      await interaction.editReply(
        `Não consegui verificar: ${error.message}`
      );
    }

    return;
  }

  if (!interaction.guild) {
    return interaction.reply({
      content: "Use o comando dentro de um servidor.",
      ephemeral: true
    });
  }

  const guildId = interaction.guildId;
  let player = client.lavalink.getPlayer(guildId);

  // PLAY
  if (command === "play") {
    const voiceChannel = interaction.member.voice?.channel;

    if (!voiceChannel) {
      return interaction.reply({
        content: "Entre em um canal de voz primeiro!",
        ephemeral: true
      });
    }

    const query = interaction.options.getString("musica");

    await interaction.deferReply();

    try {
      if (!client.lavalink.useable) {
        throw new Error("Servidor de áudio ainda não está conectado.");
      }

      player = client.lavalink.createPlayer({
        guildId,
        voiceChannelId: voiceChannel.id,
        textChannelId: interaction.channelId,
        selfDeaf: true,
        volume: 100
      });

      await player.connect();

      const result = await player.search(
        { query },
        interaction.user
      );

      if (!result || !result.tracks || result.tracks.length === 0) {
        return interaction.editReply(
          "Não encontrei essa música. Tente outro nome ou link."
        );
      }

      await player.queue.add(result.tracks[0]);

      if (!player.playing) {
        await player.play();
      }

      const track = result.tracks[0];

      await interaction.editReply(
        `🎵 **${track.info.title}**\n` +
        `Adicionada à fila com sucesso!`
      );

    } catch (error) {
      console.error("Erro no /play:", error);

      await interaction.editReply(
        `Não consegui tocar: ${error.message}`
      );
    }

    return;
  }

  // Os outros controles precisam de um player ativo
  if (!player) {
    return interaction.reply({
      content: "Não existe reprodução ativa neste servidor.",
      ephemeral: true
    });
  }

  // PAUSE
  if (command === "pause") {
    await player.pause(true);

    return interaction.reply("⏸️ Música pausada.");
  }

  // RESUME
  if (command === "resume") {
    await player.pause(false);

    return interaction.reply("▶️ Música retomada.");
  }

  // SKIP
  if (command === "skip") {
    await player.skip();

    return interaction.reply("⏭️ Próxima música!");
  }

  // STOP
  if (command === "stop") {
    await player.destroy();

    return interaction.reply(
      "⏹️ Reprodução parada e fila encerrada."
    );
  }

  // VOLUME
  if (command === "volume") {
    const volume = interaction.options.getInteger("valor");

    await player.setVolume(volume);

    return interaction.reply(
      `🔊 Volume ajustado para ${volume}%.`
    );
  }

  // QUEUE
  if (command === "queue") {
    const tracks = player.queue.tracks;

    if (!tracks || tracks.length === 0) {
      return interaction.reply(
        "A fila está vazia."
      );
    }

    const list = tracks
      .slice(0, 10)
      .map((track, index) =>
        `**${index + 1}.** ${track.info.title}`
      )
      .join("\n");

    return interaction.reply({
      content: `🎶 **Fila de músicas**\n${list}`,
      ephemeral: true
    });
  }
});

client.login(TOKEN).catch(error => {
  console.error("Erro ao conectar ao Discord:", error);
});
