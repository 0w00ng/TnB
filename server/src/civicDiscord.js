import { discordEffects } from "./discordEffects.js";
import { setInterval } from "node:timers";
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  MessageFlags,
  StringSelectMenuBuilder,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
} from "discord.js";
import { check, TreasuryError } from "./treasury.js";
import { guildMember } from "./routes/treasury.js";
import { getDb } from "./db.js";
import { prepareShop, shopBlock } from "./discordShop.js";

const meeting = ["solo", "speech", "filibuster", "martial", "hearing", "disband"];
const pick = (list, id) => list.find((x) => x.id === id);
const ids = (value) =>
  (value || "")
    .split(",")
    .map((s) => s.trim())
    .filter((x) => /^\d{16,20}$/.test(x));
export function connectCivic(client, config, store) {
  const portal = store.portal,
    env = { ...(config.bindings ?? process.env) };
  const channels = ids(env.TNB_EVENT_CHANNELS);
  const guild = () => client.guilds.cache.get(config.discordGuildId);
  const state = (id) => guild()?.voiceStates.cache.get(id)?.channelId;
  const board = config.origin + "/systems/treasury?tab=civic";
  const comm = () => guild()?.channels.cache.get(env.TNB_NOTICE_CHANNEL);
  const processEffects = discordEffects({ client, store, guild, state, channels, env });
  let running;
  async function work() {
    if (!client.isReady() || !guild()) return;
    const pending = store.disabled ? portal.load() : portal.tick();
    await processEffects(pending.effects);
    if (store.disabled) return;
    for (const job of pending.jobs.filter((j) => !j.sent && !j.failed)) {
      try {
        const ch = comm();
        check(ch?.isTextBased());
        if (portal.get("log", job.entry)?.failed) throw Error("action failed");
        const components = [
          new ActionRowBuilder().addComponents(
            new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel("공고 열람").setURL(board),
          ),
        ];
        const poll = portal.get("polls", job.entry);
        if (poll && !poll.multiple)
          poll.labels.forEach((label, i) =>
            components[0].addComponents(
              new ButtonBuilder()
                .setCustomId("vote:" + poll.id + ":" + i)
                .setLabel(label)
                .setStyle(ButtonStyle.Secondary),
            ),
          );
        await ch.send({
          content: "**[T&B " + job.title + " · " + job.id.slice(0, 8) + "]**\n" + job.body,
          allowedMentions: { parse: [] },
          components,
          nonce: job.id.replaceAll("-", "").slice(0, 24),
          enforceNonce: true,
        });
        portal.update((s) => {
          pick(s.jobs, job.id).sent = true;
        });
      } catch {
        portal.update((s, t) => {
          pick(s.jobs, job.id).failed = true;
          if (job.entry) portal.fail(s, job.entry, t);
        });
      }
    }
  }
  const flush = () =>
    (running ??= work()
      .catch((e) => console.error("T&B 복구", e.name))
      .finally(() => {
        running = null;
      }));
  let preparing;
  function prepare() {
    if (!client.isReady() || !guild() || store.disabled || env.TNB_SETUP_SHOP !== "1") return;
    return (preparing ??= prepareShop(guild(), store.db, env)
      .catch((e) => console.error("T&B 상점 설정", e.code || e.name))
      .finally(() => {
        preparing = null;
      }));
  }
  client.once("clientReady", prepare);
  client.on("voiceStateUpdate", (old, next) => {
    if (next.guild?.id !== config.discordGuildId) return;
    if (old.serverMute && next.channelId && !next.serverMute) {
      portal.update((s, t) => {
        for (const x of s.effects) {
          if (x.key === "mute" && x.before?.serverMute === false && x.target === next.id && !x.restored) {
            x.end ??= t;
            x.restored = true;
          }
        }
      });
    }
    if (old.channelId !== next.channelId) void flush();
  });
  setInterval(prepare, 60000).unref();
  setInterval(flush, 2000).unref();
  setInterval(() => {
    if (!store.disabled && client.isReady())
      try {
        portal.voice(getDb(), config.discordGuildId);
      } catch (e) {
        console.error("음성 보상", e.name);
      }
  }, 60000).unref();
  const blocked = (key, source) =>
    !client.isReady() || !guild()
      ? "봇 연결을 기다리고 있습니다."
      : shopBlock(key, guild(), env, channels, source);
  const view = (id) => {
    const data = portal.view(id);
    return {
      ...data,
      catalog: data.catalog.map((p) => ({ ...p, blocked: blocked(p.key) })),
      channels: channels.map((id) => ({ id, name: guild()?.channels.cache.get(id)?.name || id })),
      announcements: !!comm(),
    };
  };
  async function run(id, input) {
    check(!store.disabled);
    const b = { ...input, audience: undefined };
    if (["buy", "use"].includes(b.action)) {
      const reason = blocked(b.key, b.action === "use" ? state(id) : undefined);
      check(!reason, reason);
    }
    if (b.action === "use") {
      if (["kick", "move", "mute", "cell", "exile"].includes(b.key)) {
        check(
          channels.includes(state(id)) && state(id) === state(b.target),
          "같은 이벤트 음성방에 입장하세요.",
        );
        if (b.key === "mute")
          check(
            guild().voiceStates.cache.get(b.target)?.serverMute === false,
            "이미 서버 음소거 상태입니다. 기존 제재는 변경하지 않습니다.",
          );
        if (b.key === "move")
          check(
            channels.includes(b.channel) && state(id) !== b.channel,
            "현재 방과 다른 이벤트 음성방을 선택하세요.",
          );
      }
      if (meeting.includes(b.key)) {
        const src = state(id);
        check(channels.includes(src), "이벤트 전용 채널에 먼저 입장하세요.");
        b.channel = src;
        b.audience = [...guild().voiceStates.cache.values()]
          .filter((v) => v.channelId === src)
          .map((v) => v.id);
      }
      check(client.isReady(), "봇 연결이 필요합니다.");
    }
    portal.execute(id, b);
    if (running) await running;
    await flush();
    if (b.action === "use" && portal.failed(b.requestId))
      check(false, "Discord 실행에 실패해 결제를 취소했습니다.");
    return view(id);
  }
  store.civicApi = { view, run };
  commands(client, config, store, board);
}
function commands(client, config, store, url) {
  const lookup = {
    잔액: null,
    상점: null,
    구매: null,
    보관함: null,
    사용: null,
    방어: "shield",
    반사: "reflect",
    탄핵발의: "impeach",
    탄핵현황: null,
    투표: null,
    법안발의: "bill",
    계엄선포: "martial",
    계엄해제: "lift",
    용서: "forgive",
    특별사면: "pardon",
    재심청구: "retrial",
    청문회: "hearing",
    자유발언: "solo",
    반론: "rebut",
    발언종료: null,
    직책: null,
    경매: null,
    입찰: null,
    권한기록: null,
    참여설정: null,
    긴급해제: null,
  };
  client.once("clientReady", async () => {
    try {
      const guild = await client.guilds.fetch(config.discordGuildId);
      const existing = await guild.commands.fetch();
      for (const name of Object.keys(lookup)) {
        if (existing.some((c) => c.name === name)) continue;
        const options = [];
        const opt = (name, description, type = 3) =>
          options.push({ name, description, type, required: false });
        if (["구매", "사용", "입찰"].includes(name)) opt("상품", "상점 상품명 또는 직책명");
        if (name === "입찰") opt("금액", "입찰할 TBC", 4);
        if (["사용", "탄핵발의", "특별사면", "청문회"].includes(name)) opt("대상", "대상 멤버", 6);
        if (["투표", "사용", "용서", "재심청구"].includes(name)) opt("번호", "안건 또는 사건 ID");
        if (name === "투표") opt("선택", "1부터 시작하는 선택지 번호", 4);
        if (["사용", "탄핵발의", "법안발의", "청문회"].includes(name)) {
          opt("제목", "문서 제목");
          opt("내용", "사유 또는 상품 입력값");
        }
        if (name === "사용") opt("채널", "지정 이벤트 음성 채널", 7);
        if (name === "참여설정") opt("동의", "참여 동의 또는 해제", 5);
        await guild.commands.create({ name, description: "T&B 사내 포털 · " + name, options });
      }
    } catch (e) {
      console.error("T&B 명령 등록", e.code || e.name);
    }
  });
  client.on("interactionCreate", async (i) => {
    if (i.guildId !== config.discordGuildId) return;
    const name = i.commandName;
    const custom = i.customId || "";
    if (!(i.isChatInputCommand() && Object.hasOwn(lookup, name)) && !/^(vote:|civic:)/.test(custom)) return;
    try {
      if (custom === "civic:bid") {
        const modal = new ModalBuilder().setCustomId("civic:bidForm").setTitle("직책 입찰");
        for (const label of ["직책", "금액"])
          modal.addComponents(
            new ActionRowBuilder().addComponents(
              new TextInputBuilder().setCustomId(label).setLabel(label).setStyle(TextInputStyle.Short),
            ),
          );
        await i.showModal(modal);
        return;
      }
      await i.deferReply({ flags: MessageFlags.Ephemeral });
      const user = await guildMember(config, i.user.id);
      check(!store.disabled);
      store.register(user);
      const { view, run } = store.civicApi;
      const v = view(user.id),
        [type, ref, index] = custom.split(":");
      const opt = (k) => i.options?.get(k)?.value;
      const field = (k) => (i.isModalSubmit() ? i.fields.getTextInputValue(k) : null);
      const [selected, quoted] = (i.values?.[0] || "").split(":");
      const value = selected || opt("상품") || field("직책") || lookup[name];
      const p = v.catalog.find((x) => x.key === value || x.name === value);
      if (ref === "buy")
        check(p && Number(quoted) === p.price, "가격이 바뀌었습니다. /상점에서 다시 선택하세요.");
      const data = {
        requestId: i.id,
        key: p?.key,
        price: p?.price,
        ref: opt("번호"),
        target: opt("대상"),
        title: opt("제목"),
        content: opt("내용"),
        channel: opt("채널"),
      };
      if (type === "vote" || name === "투표")
        Object.assign(data, {
          action: "vote",
          ref: ref || opt("번호"),
          choices: [index ? Number(index) : Number(opt("선택")) - 1],
        });
      else if (name === "참여설정" && typeof opt("동의") === "boolean")
        Object.assign(data, { action: "consent", enabled: opt("동의") });
      else if (name === "긴급해제") data.action = v.admin ? "panic" : "consent";
      else if (name === "발언종료") data.action = "end";
      else if (name === "입찰" || ref === "bidForm")
        Object.assign(data, { action: "bid", amount: Number(opt("금액") || field("금액")) });
      else if (name === "구매" || ref === "buy") data.action = "buy";
      else if (lookup[name] || name === "사용") data.action = "use";
      if (data.action) await run(user.id, data);
      const w = store.wallet(user.id, { scope: "summary" }),
        label = (k) => v.catalog.find((x) => x.key === k)?.name;
      const lines = [
        data.action ? "처리 내역을 포털에서 확인하세요." : "T&B · " + name,
        "사용 가능 " + w.free + " / 예치 " + w.held + " TBC",
      ];
      if (name === "보관함")
        lines.push(...v.catalog.filter((x) => x.quantity).map((x) => x.name + " × " + x.quantity));
      if (name === "참여설정") lines.push("이벤트 참여 " + (view(user.id).consent ? "동의" : "해제"));
      if (["직책", "경매"].includes(name))
        lines.push(
          ...v.bids.map(
            (x) =>
              label(x.key) +
              " · " +
              x.amount +
              " TBC · " +
              (v.positions.find((y) => !y.end && y.key === x.key)?.id || "공석"),
          ),
        );
      if (["탄핵현황", "투표"].includes(name))
        lines.push(
          ...v.polls.slice(-6).map((x) => x.title + " " + x.id + " " + (x.result || x.labels.join("/"))),
        );
      if (name === "권한기록")
        lines.push(...v.log.slice(0, 8).map((x) => label(x.key) + " " + x.actor + " " + x.id));
      const components = [
        new ActionRowBuilder().addComponents(
          new ButtonBuilder().setLabel("포털 열기").setStyle(ButtonStyle.Link).setURL(url),
          new ButtonBuilder().setLabel("입찰").setStyle(ButtonStyle.Secondary).setCustomId("civic:bid"),
        ),
      ];
      if (name === "상점") {
        const products = v.catalog.filter((x) => x.group !== "기간제직책" && x.key !== "lift" && !x.blocked);
        lines.push("봇 권한과 채널 설정이 준비된 상품만 표시합니다.");
        for (const [i, part] of [products.slice(0, 23), products.slice(23)]
          .filter((part) => part.length)
          .entries())
          components.push(
            new ActionRowBuilder().addComponents(
              new StringSelectMenuBuilder()
                .setCustomId("civic:buy:" + i)
                .setPlaceholder("선택 즉시 구매 · " + (i + 1))
                .addOptions(
                  part.map((x) => ({
                    label: x.name + " · " + x.price + " TBC",
                    value: x.key + ":" + x.price,
                  })),
                ),
            ),
          );
      }
      await i.editReply({
        content: lines.join("\n").slice(0, 1900),
        components,
        allowedMentions: { parse: [] },
      });
    } catch (e) {
      if (i.deferred)
        await i
          .editReply(e instanceof TreasuryError ? e.message : "처리 실패 · 포털에서 상태를 확인하세요.")
          .catch(() => {});
    }
  });
}
