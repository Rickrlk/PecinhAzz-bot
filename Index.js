
const {
  Client,
  GatewayIntentBits,
  REST,
  Routes,
  SlashCommandBuilder
} = require("discord.js");

const TOKEN = process.env.DISCORD_TOKEN;
const CLIENT_ID = process.env.CLIENT_ID;

if (!TOKEN || !CLIENT_ID) {
  throw new Error("Configure DISCORD_TOKEN e CLIENT_ID nas variáveis.");
}

const client = new Client({
  intents: [GatewayIntentBits.Guilds]
});

const commands = [
  new SlashCommandBuilder()
    .setName("bypass")
    .setDescription("Verifica redirecionamentos de um link")
    .addStringOption(option =>
      option.setName("link")
        .setDescription("Link que deseja verificar")
        .setRequired(true)
    )
].map(command => command.toJSON());

async function resolveLink(input) {
  let current = new URL(input);
  const history = [];

  for (let i = 0; i < 10; i++) {
    if (!["http:", "https:"].includes(current.protocol)) {
      throw new Error("Somente links HTTP e HTTPS são aceitos.");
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

client.once("ready", async () => {
  console.log(`Conectado como ${client.user.tag}`);

  const rest = new REST({ version: "10" }).setToken(TOKEN);

  await rest.put(
    Routes.applicationCommands(CLIENT_ID),
    { body: commands }
  );

  console.log("Comando /bypass registrado.");
});

client.on("interactionCreate", async interaction => {
  if (!interaction.isChatInputCommand()) return;
  if (interaction.commandName !== "bypass") return;

  await interaction.deferReply({ ephemeral: true });

  try {
    const link = interaction.options.getString("link");

    if (!/^https?:\/\//i.test(link)) {
      throw new Error("Envie um link começando com http:// ou https://");
    }

    const result = await resolveLink(link);

    await interaction.editReply({
      content:
        `**Link final:**\n${result.final}\n\n` +
        `**Redirecionamentos encontrados:** ${result.history.length}`
    });
  } catch (error) {
    await interaction.editReply(`Não consegui verificar: ${error.message}`);
  }
});

client.login(TOKEN);
