import { ActionRowBuilder, ButtonBuilder, ButtonStyle, MessageFlags } from "discord.js";
import { guildMember, issueLoginCode } from "./routes/treasury.js";
import { TreasuryError } from "./treasury.js";

export function treasuryBot(client, config, store) {
  const url = config.origin + "/systems/treasury";
  client.once("clientReady", async () => {
    try {
      const guild = await client.guilds.fetch(config.discordGuildId);
      if (config.botLogin)
        await guild.commands.create({ name: "로그인", description: "T&B 웹사이트 일회용 로그인 코드 발급" });
      await guild.commands.create({ name: "내기", description: "내 지갑과 최근 모집 계약 확인 및 참여" });
    } catch {
      console.error("Treasury command registration failed");
    }
  });
  client.on("interactionCreate", async (i) => {
    if (i.guildId !== config.discordGuildId) return;
    const button = i.isButton() && i.customId.startsWith("tnb:");
    const login = config.botLogin && i.isChatInputCommand() && i.commandName === "로그인";
    if (!login && !button && !(i.isChatInputCommand() && i.commandName === "내기")) return;
    try {
      await i.deferReply({ flags: MessageFlags.Ephemeral });
      const member = await guildMember(config, i.user.id);
      if (store.disabled) return await i.editReply("원장 확인 중입니다. 잠시 후 다시 시도하세요.");
      if (login) {
        const code = issueLoginCode(store.db, member.id);
        return await i.editReply(
          "3분 안에 아래 사이트에 코드를 입력하세요. 다른 사람에게 공유하지 마세요.\n" +
            url +
            "\n`" +
            code +
            "`",
        );
      }
      store.register(member);
      if (button) {
        const [, id, version, role] = i.customId.split(":");
        store.execute(member.id, { action: "join", id, version: Number(version), role, requestId: i.id });
        return await i.editReply("참여했습니다. " + url + "?contract=" + id);
      }
      const w = store.wallet(member.id, { scope: "bot" });
      const components = [];
      for (const c of w.contracts
        .filter(
          (c) =>
            c.state === "open" &&
            (!c.target || c.target === member.id) &&
            !c.people.some((p) => p.id === member.id),
        )
        .slice(0, 5)) {
        const row = new ActionRowBuilder().addComponents(
          new ButtonBuilder()
            .setStyle(ButtonStyle.Link)
            .setURL(url + "?contract=" + c.id)
            .setLabel(c.title.slice(0, 40)),
        );
        for (const [role, n, label] of [
          ["payer", c.count, "비용 부담"],
          ["worker", c.workers, "수락"],
        ]) {
          if (c.people.filter((p) => p.role === role).length < n)
            row.addComponents(
              new ButtonBuilder()
                .setStyle(ButtonStyle.Primary)
                .setLabel(
                  (role === "payer"
                    ? c.amount
                      ? label + " " + c.amount * Math.max(1, c.workers) + " TBC"
                      : "실물 참여"
                    : label) + " · 조건 동의",
                )
                .setCustomId(["tnb", c.id, c.version, role].join(":")),
            );
        }
        components.push(row);
      }
      await i.editReply({
        content: `사용 가능 ${w.free} · 예치 ${w.held} TBC\n제목을 눌러 조건과 기한을 확인한 뒤 참여하세요. ${url}`,
        components,
      });
    } catch (e) {
      if (!i.deferred) console.error("Discord reply failed", e.name, e.code);
      if (i.deferred)
        await i
          .editReply(e instanceof TreasuryError ? e.message : "인증 또는 계약 처리 실패")
          .catch(() => {});
    }
  });
}
