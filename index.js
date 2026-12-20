
const http = require("http");
const { spawn } = require("child_process");

const {
  Client,
  GatewayIntentBits,
  REST,
  Routes,
  SlashCommandBuilder,
  Events
} = require("discord.js");

const {
  joinVoiceChannel,
  createAudioPlayer,
  createAudioResource,
  AudioPlayerStatus,
  VoiceConnectionStatus,
  StreamType,
  entersState
} = require("@discordjs/voice");

const TOKEN = process.env.DISCORD_TOKEN;
const CLIENT_ID = process.env.CLIENT_ID;
const PORT = process.env.PORT || 3000;

if (!TOKEN || !CLIENT_ID) {
  throw new Error("Configure DISCORD_TOKEN e CLIENT_ID.");
}

const server = http.createServer((req, res) => {
  res.writeHead(200, { "Content-Type": "text/plain" });
  res.end("PecinhAzz bot online!");
});

server.listen(PORT, "0.0.0.0", () => {
  console.log(`Servidor HTTP ativo na porta ${PORT}`);
});

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildVoiceStates
  ]
});

const music = new Map();

const commands = [
  new SlashCommandBuilder()
    .setName("bypass")
    .setDescription("Verifica redirecionamentos HTTP")
    .addStringOption(option =>
      option.setName("link")
        .setDescription("Link que deseja verificar")
        .setRequired(true)
    ),

  new SlashCommandBuilder()
    .setName("play")
    .setDescription("Toca um link direto de áudio")
    .addStringOption(option =>
      option.setName("link")
        .setDescription("URL do áudio")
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
    .setDescription("Pula para a próxima música"),

  new SlashCommandBuilder()
    .setName("back")
    .setDescription("Volta para a música anterior"),

  new SlashCommandBuilder()
    .setName("stop")
    .setDescription("Para a música e limpa a fila")
].map(command => command.toJSON());

function getState(guildId) {
  if (!music.has(guildId)) {
    const player = createAudioPlayer();

    const state = {
      player,
      connection: null,
      queue: [],
      history: [],
      current: null,
      process: null
    };

    player.on(AudioPlayerStatus.Idle, () => {
      if (state.process) {
        state.process.kill("SIGKILL");
        state.process = null;
      }

      if (state.current) {
        state.history.push(state.current);
        if (state.history.length > 30) {
          state.history.shift();
        }
      }

      state.current = null;

      const next = state.queue.shift();

      if (next) {
        startTrack(state, next);
      }
    });

    player.on("error", error => {
      console.error("Erro no player:", error.message);
    });

    music.set(guildId, state);
  }

  return music.get(guildId);
}

async function connectToVoice(state, channel) {
  if (
    state.connection &&
    state.connection.state.status !== VoiceConnectionStatus.Destroyed
  ) {
    if (state.connection.joinConfig.channelId !== channel.id) {
      state.connection.destroy();
      state.connection = null;
    }
  }

  if (!state.connection) {
    state.connection = joinVoiceChannel({
      channelId: channel.id,
      guildId: channel.guild.id,
      adapterCreator: channel.guild.voiceAdapterCreator,
      selfDeaf: true
    });

    state.connection.subscribe(state.player);
  }

  await entersState(
    state.connection,
    VoiceConnectionStatus.Ready,
    20000
  );
}

function startTrack(state, track) {
  const url = new URL(track.url);

  if (!["http:", "https:"].includes(url.protocol)) {
    throw new Error("Somente links HTTP e HTTPS são aceitos.");
  }

  console.log("Tocando:", track.url);

  const ffmpeg = spawn("ffmpeg", [
    "-nostdin",
    "-hide_banner",
    "-loglevel", "error",
    "-i", track.url,
    "-vn",
    "-f", "s16le",
    "-ar", "48000",
    "-ac", "2",
    "pipe:1"
  ], {
    stdio: ["ignore", "pipe", "pipe"]
  });

  state.process = ffmpeg;
  state.current = track;

  ffmpeg.stderr.on("data", data => {
    console.error("FFmpeg:", data.toString());
  });

  ffmpeg.on("error", error => {
    console.error("Erro ao iniciar FFmpeg:", error.message);
  });

  ffmpeg.on("close", code => {
    if (code !== 0 && code !== null) {
      console.error("FFmpeg terminou com código:", code);
    }
  });

  const resource = createAudioResource(ffmpeg.stdout, {
    inputType: StreamType.Raw,
    inlineVolume: true
  });

  state.player.play(resource);
}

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

    if (!location) {
      return { final: current.href, history };
    }

    current = new URL(location, current);
  }

  throw new Error("Limite de redirecionamentos atingido.");
}

client.once(Events.ClientReady, async readyClient => {
  console.log(`Conectado como ${readyClient.user.tag}`);

  const rest = new REST({ version: "10" }).setToken(TOKEN);

  await rest.put(
    Routes.applicationCommands(CLIENT_ID),
    { body: commands }
  );

  console.log("Comandos registrados.");
});

client.on("interactionCreate", async interaction => {
  if (!interaction.isChatInputCommand()) return;

  const command = interaction.commandName;

  if (command === "bypass") {
    await interaction.deferReply({ ephemeral: true });

    try {
      const link = interaction.options.getString("link");

      if (!/^https?:\/\//i.test(link)) {
        throw new Error("Envie um link HTTP ou HTTPS válido.");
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
      content: "Use este comando dentro de um servidor.",
      ephemeral: true
    });
  }

  const guildId = interaction.guild.id;
  const state = getState(guildId);

  if (command === "play") {
    const member = interaction.member;
    const channel = member.voice?.channel;

    if (!channel) {
      return interaction.reply({
        content: "Entre em uma call primeiro!",
        ephemeral: true
      });
    }

    const link = interaction.options.getString("link");

    try {
      const url = new URL(link);

      if (!["http:", "https:"].includes(url.protocol)) {
        throw new Error("Link inválido.");
      }

      await interaction.deferReply();

      await connectToVoice(state, channel);

      const track = {
        url: url.href,
        requester: interaction.user.username
      };

      if (state.player.state.status === AudioPlayerStatus.Idle) {
        startTrack(state, track);

        await interaction.editReply(
          "🎵 Iniciando reprodução do áudio!"
        );
      } else {
        state.queue.push(track);

        await interaction.editReply(
          `🎶 Música adicionada à fila. Posição: ${state.queue.length}`
        );
      }
    } catch (error) {
      await interaction.reply({
        content: `Não consegui iniciar: ${error.message}`,
        ephemeral: true
      }).catch(() => {});
    }

    return;
  }

  if (command === "pause") {
    if (state.player.pause()) {
      return interaction.reply("⏸️ Música pausada.");
    }

    return interaction.reply({
      content: "Não há música tocando.",
      ephemeral: true
    });
  }

  if (command === "resume") {
    if (state.player.unpause()) {
      return interaction.reply("▶️ Música retomada.");
    }

    return interaction.reply({
      content: "Não há música pausada.",
      ephemeral: true
    });
  }

  if (command === "skip") {
    if (!state.current) {
      return interaction.reply({
        content: "Não há música tocando.",
        ephemeral: true
      });
    }

    state.player.stop();
    return interaction.reply("⏭️ Pulando música...");
  }

  if (command === "back") {
    const previous = state.history.pop();

    if (!previous) {
      return interaction.reply({
        content: "Não existe música anterior.",
        ephemeral: true
      });
    }

    if (state.current) {
      state.queue.unshift(state.current);
    }

    state.queue.unshift(previous);
    state.player.stop();

    return interaction.reply("⏮️ Voltando à música anterior...");
  }

  if (command === "stop") {
    state.queue = [];
    state.history = [];
    state.current = null;

    if (state.process) {
      state.process.kill("SIGKILL");
      state.process = null;
    }

    state.player.stop();

    if (state.connection) {
      state.connection.destroy();
      state.connection = null;
    }

    return interaction.reply("⏹️ Reprodução parada e fila limpa.");
  }
});

client.login(TOKEN).catch(error => {
  console.error("Erro ao conectar ao Discord:", error);
});
