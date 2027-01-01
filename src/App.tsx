import { flushSync } from "react-dom";
import { useRef, useEffect, useState } from "react";
import { doc, onSnapshot } from "firebase/firestore";
import { db, login, command } from "./firebase";
import type { Room } from "./types";
type Run = (
  action: string,
  payload?: Record<string, unknown>,
) => Promise<boolean | void>;
const emptyDraft = { text: "", target: "", anonymous: true };

export default function App() {
  const [uid, setUid] = useState(""),
    [code, setCode] = useState(() => {
      const saved = localStorage.getItem("party-room") || "";
      const linked = new URLSearchParams(location.search)
        .get("room")
        ?.toUpperCase();
      return linked && linked !== saved ? "" : saved;
    }),
    [room, setRoom] = useState<Room | null>(null),
    [name, setName] = useState(localStorage.getItem("party-name") || ""),
    [joinCode, setJoinCode] = useState(
      new URLSearchParams(location.search).get("room") || "",
    ),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [online, setOnline] = useState(navigator.onLine),
    [synced, setSynced] = useState(false),
    [tab, setTab] = useState("game"),
    [draft, setDraft] = useState(emptyDraft),
    [notice, setNotice] = useState("");
  useEffect(() => {
    login()
      .then((u) => setUid(u.uid))
      .catch((e) =>
        setError("登入失敗。請確認本機 Firebase 已啟動。" + e.message),
      );
    const on = () => setOnline(true),
      off = () => setOnline(false);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    return () => {
      window.removeEventListener("online", on);
      window.removeEventListener("offline", off);
    };
  }, []);
  useEffect(() => {
    if (!uid || !code) return;
    setSynced(false);
    return onSnapshot(
      doc(db, "rooms", code, "views", uid),
      { includeMetadataChanges: true },
      (snap) => {
        setSynced(!snap.metadata.fromCache);
        if (snap.exists()) {
          setRoom(snap.data() as Room);
        } else if (!snap.metadata.fromCache) {
          setError("房間已關閉，或你已被移出。");
          setRoom(null);
          setCode("");
          localStorage.removeItem("party-room");
        }
      },
      (e) => {
        setError("無法同步：" + e.message);
        setSynced(false);
        if (e.code === "permission-denied") {
          setRoom(null);
          setCode("");
          localStorage.removeItem("party-room");
          setError("房間已到期、已關閉，或你已被主持人移出。");
        }
      },
    );
  }, [uid, code]);
  useEffect(() => {
    if (!uid || !code || !online) return;
    const beat = () => command("presence", { code }).catch(() => {});
    void beat();
    const timer = setInterval(beat, 45000);
    return () => clearInterval(timer);
  }, [uid, code, online]);
  async function run(a: string, p: Record<string, unknown> = {}) {
    if (busy) return false;
    setBusy(true);
    setError("");
    try {
      await command(a, { ...p, code });
      if (a === "rename") localStorage.setItem("party-name", String(p.name));
      return true;
    } catch (e) {
      setError((e as Error).message);
      throw e;
    } finally {
      setBusy(false);
    }
  }
  const safe: Run = async (a, p) => {
    try {
      return await run(a, p);
    } catch {
      return false;
    }
  };
  async function enter(create = false) {
    setBusy(true);
    setError("");
    try {
      const result = await command(create ? "create" : "join", {
        name,
        code: joinCode.trim().toUpperCase(),
      });
      localStorage.setItem("party-name", name);
      localStorage.setItem("party-room", result.code);
      setDraft(emptyDraft);
      setCode(result.code);
      history.replaceState(null, "", `?room=${result.code}`);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const host = room?.host === uid;
  async function share() {
    const joinUrl = new URL(import.meta.env.BASE_URL, location.origin);
    joinUrl.searchParams.set("room", code);
    const url = joinUrl.toString();
    try {
      if (navigator.share) await navigator.share({ title: "聊聊箱", url });
      else await navigator.clipboard.writeText(url);
      setNotice("房間網址已分享／複製");
    } catch {
      setNotice(`加入網址：${url}`);
    }
  }
  if (!code)
    return (
      <main className="landing">
        <div className="intro">
          <svg width="110" height="88" viewBox="0 0 110 88" aria-hidden="true">
            <path
              fill="#ec805b"
              d="M46 24h41q17 0 17 17v12q0 15-14 16l3 13-21-13H46Z"
            />
            <path
              fill="#33685e"
              stroke="#faf5e9"
              strokeWidth="4"
              d="M24 5h37q19 0 19 19v13q0 18-19 18H39L15 70l4-16Q5 51 5 37V24Q5 5 24 5Z"
            />
            {[26, 42, 58].map((x) => (
              <circle key={x} cx={x} cy="30" r="4" fill="#fffdf7" />
            ))}
          </svg>
          <h1>聊聊箱</h1>
        </div>{" "}
        <section className="entry">
          <label>
            暱稱
            <input
              maxLength={16}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="輸入暱稱"
            />
          </label>
          <label>
            房間代碼
            <input
              autoCapitalize="characters"
              maxLength={6}
              value={joinCode}
              onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
              placeholder="6 位房間碼"
            />
          </label>
          <button
            className="primary"
            disabled={busy || !uid || !name.trim() || joinCode.length !== 6}
            onClick={() => enter()}
          >
            加入房間
          </button>
          <div className="divider">或</div>
          <button
            className="dark"
            disabled={busy || !uid || !name.trim()}
            onClick={() => enter(true)}
          >
            建立新房間
          </button>
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
        </section>
      </main>
    );
  return (
    <div className="app">
      <header>
        <Brand />
        <button className="room-code" onClick={share}>
          ROOM <b>{code}</b> ↗
        </button>
        <span
          className={
            online && synced ? "connection" : "connection disconnected"
          }
        >
          {online && synced ? "● 即時連線" : online ? "◌ 重新同步" : "● 離線"}
        </span>
      </header>
      <main className="content">
        {(!online || !synced) && (
          <p className="banner" role="status">
            {online
              ? "正在連線與同步，操作恢復後即可繼續。"
              : "連線中斷，已保留目前畫面。重新連線後再送出操作。"}
          </p>
        )}
        {error && (
          <p className="error" role="alert">
            {error}
            <button onClick={() => setError("")}>關閉</button>
          </p>
        )}
        {notice && (
          <p className="banner" onClick={() => setNotice("")}>
            {notice}
          </p>
        )}
        {!room ? (
          <section className="panel">
            <h2>正在找到房間成員…</h2>
            <button
              onClick={() => {
                setCode("");
                localStorage.removeItem("party-room");
              }}
            >
              返回入口
            </button>
          </section>
        ) : (
          <>
            <div className="page-heading">
              <div>
                <p className="eyebrow">
                  {host ? "主持人" : "玩家"}
                  {room.questions.some(
                    (q) =>
                      q.id === room.current.box &&
                      q.target === uid &&
                      !q.passed,
                  )
                    ? " · 本題指定回答者"
                    : ""}
                </p>
                <h1>
                  {tab === "people"
                    ? "房間成員"
                    : tab === "notices"
                      ? "房間動態"
                      : "聊聊箱"}
                </h1>
              </div>
              <span className="pill">
                {Object.keys(room.members).length} 人在房間
              </span>
            </div>
            <fieldset
              disabled={busy || !online || !synced}
              className="workspace"
            >
              {tab === "people" ? (
                <section className="panel">
                  <label>
                    修改我的暱稱
                    <input
                      value={name}
                      maxLength={16}
                      onChange={(e) => setName(e.target.value)}
                    />
                  </label>
                  <button onClick={() => safe("rename", { name })}>
                    儲存暱稱
                  </button>
                  <div className="members">
                    {Object.entries(room.members).map(([id, m]) => (
                      <article key={id}>
                        <span className="avatar">{m.name.slice(0, 1)}</span>
                        <div>
                          <b>
                            {m.name}
                            {id === uid ? "（你）" : ""}
                          </b>
                          <small>
                            {id === room.host ? "主持人 · " : ""}
                            {Date.now() - m.seen < 90000
                              ? "最近在線"
                              : "暫時離線"}
                          </small>
                        </div>
                        {host && id !== uid && (
                          <>
                            <button
                              onClick={() => safe("transfer", { uid: id })}
                            >
                              移交
                            </button>
                            <button
                              className="danger"
                              onClick={() => {
                                if (confirm(`將 ${m.name} 移出房間？`))
                                  void safe("kick", { uid: id });
                              }}
                            >
                              移出
                            </button>
                          </>
                        )}
                      </article>
                    ))}
                  </div>
                  <button
                    onClick={async () => {
                      if (
                        host &&
                        !confirm(
                          "關閉房間後，所有玩家都會離開且無法再加入。確定關閉？",
                        )
                      )
                        return;
                      try {
                        await run("leave");
                        setCode("");
                        setRoom(null);
                        localStorage.removeItem("party-room");
                        history.replaceState(null, "", "/");
                      } catch {}
                    }}
                  >
                    {host ? "關閉房間" : "離開房間"}
                  </button>
                  <p className="hint">
                    {host
                      ? "關閉後會立即停止所有人的存取，並清理房間資料與圖片。"
                      : "離開後，其他玩家仍可繼續活動。"}
                  </p>
                </section>
              ) : tab === "notices" ? (
                <section className="panel">
                  {[...room.notifications].reverse().map((n) => (
                    <article key={n.id}>
                      <small>{new Date(n.at).toLocaleTimeString()}</small>
                      <p>{n.text}</p>
                    </article>
                  ))}
                  {!room.notifications.length && (
                    <p>活動才剛開始，還沒有動態。</p>
                  )}
                </section>
              ) : (
                <>
                  <Questions
                    draft={draft}
                    setDraft={setDraft}
                    room={room}
                    uid={uid}
                    host={host}
                    run={safe}
                  />{" "}
                </>
              )}
            </fieldset>
          </>
        )}
      </main>
      <nav>
        <button
          className={tab === "game" ? "active" : ""}
          onClick={() => setTab("game")}
        >
          ◈<span>聊聊</span>
        </button>
        <button
          className={tab === "people" ? "active" : ""}
          onClick={() => setTab("people")}
        >
          ♧<span>房間成員</span>
        </button>
        <button
          className={tab === "notices" ? "active" : ""}
          onClick={() => setTab("notices")}
        >
          ◷<span>動態</span>
        </button>
      </nav>
      {busy && (
        <div className="toast" role="status">
          正在送出…
        </div>
      )}
    </div>
  );
}
function Brand() {
  return (
    <div className="brand">
      <span>•••</span>
      <b>聊聊箱</b>
    </div>
  );
}
function Questions({
  draft,
  setDraft,
  room,
  uid,
  host,
  run,
}: {
  room: Room;
  uid: string;
  draft: typeof emptyDraft;
  setDraft: React.Dispatch<React.SetStateAction<typeof emptyDraft>>;
  host: boolean;
  run: Run;
}) {
  const mode = "box";
  const { text, anonymous, target } = draft;
  const [filter, setFilter] = useState("approved");
  const picker = useRef<HTMLDialogElement>(null);
  // Keep positions fixed while presence updates or new members arrive.
  const [choices, setChoices] = useState<string[]>([]);
  const missing = !!target && !room.members[target];
  const nameOf = (id: string) =>
    !id
      ? "大家一起聊"
      : !room.members[id]
        ? "已離開玩家"
        : room.members[id].name + (id === uid ? "（關於我）" : "");
  const vote = room.finishVote;
  const turn = vote?.turn ?? room.current[mode] ?? null;
  const q = room.questions.find((x) => x.id === room.current[mode]);
  return (
    <>
      <section className="panel play-panel">
        <h2 className="question">{q?.text || "今天想聊什麼？"}</h2>
        {q && (
          <>
            <p className="hint">
              {q.author}
              {q.target
                ? ` → ${room.members[q.target]?.name || "已離開玩家"}`
                : ""}
            </p>
            <div className="pass-row">
              <span>{q.passed ? "這題已 PASS，沒關係。" : "可以跳過"}</span>
              <button
                className="dark"
                disabled={
                  !!q.passed || !!(q.target && q.target !== uid && !host)
                }
                onClick={() => run("pass", { id: q.id })}
              >
                PASS
              </button>
            </div>
            {vote && (
              <div className="pass-row">
                <span aria-live="polite">
                  {vote.count} 人聊完，滿 {vote.required} 人自動換題
                </span>
                <button
                  key={vote.turn}
                  className="primary"
                  disabled={vote.voted}
                  onClick={() => run("finish", { id: q.id, turn })}
                >
                  {vote.voted ? "已聊完 ✓" : "聊完"}
                </button>
              </div>
            )}
            <Discussion
              key={q.id}
              target={q.id}
              room={room}
              uid={uid}
              run={run}
            />
          </>
        )}
        {host && (
          <div className="host-controls">
            <button
              className="primary"
              onClick={() => run("draw", { mode, turn })}
            >
              {q ? "抽下一題" : "隨機抽一題"}
            </button>
            {q && (
              <div className="actions">
                <button
                  onClick={() =>
                    run("moderate", { id: q.id, status: "played" })
                  }
                >
                  標記已玩
                </button>
              </div>
            )}
          </div>
        )}
      </section>
      <section className="panel">
        <h2>提問</h2>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (
              !missing &&
              (await run("submit", { mode, text, anonymous, target })) !== false
            )
              setDraft((prev) => ({ ...prev, text: "" }));
          }}
        >
          <label>
            <textarea
              value={text}
              maxLength={300}
              required
              onChange={(e) => setDraft({ ...draft, text: e.target.value })}
              placeholder="寫下你的問題…"
            />
          </label>
          <button
            type="button"
            aria-haspopup="dialog"
            style={{ width: "100%", overflowWrap: "anywhere" }}
            onClick={() => {
              setChoices(["", ...Object.keys(room.members).sort()]);
              picker.current?.showModal();
              picker.current?.scrollTo(0, 0);
            }}
          >
            想問誰 · {nameOf(target)} ▾
          </button>
          <dialog
            ref={picker}
            aria-label="想問誰"
            style={{
              width: "min(90vw, 380px)",
              maxHeight: "70dvh",
              border: 0,
              borderRadius: 18,
              overscrollBehavior: "contain",
            }}
          >
            <div style={{ display: "grid", gap: 8 }}>
              <button type="button" onClick={() => picker.current?.close()}>
                取消
              </button>
              {choices.map((id) => (
                <button
                  key={id}
                  type="button"
                  disabled={!!id && !room.members[id]}
                  aria-pressed={target === id}
                  style={{ overflowWrap: "anywhere" }}
                  onClick={() => {
                    setDraft({ ...draft, target: id });
                    picker.current?.close();
                  }}
                >
                  {nameOf(id)}
                </button>
              ))}
            </div>
          </dialog>
          {missing && <p role="alert">指定的玩家已離開，請重新選擇想問誰。</p>}
          <label className="check">
            <input
              type="checkbox"
              checked={anonymous}
              onChange={(e) =>
                setDraft({ ...draft, anonymous: e.target.checked })
              }
            />
            匿名投稿
          </label>
          <button className="dark" disabled={missing}>
            送出問題
          </button>
        </form>
      </section>
      {host && (
        <section className="panel">
          <h2>題目管理</h2>
          <div className="actions">
            {[
              ["approved", "可抽取"],
              ["hidden", "已隱藏"],
              ["played", "已玩"],
            ].map(([v, l]) => (
              <button
                key={v}
                className={filter === v ? "selected" : ""}
                onClick={() => setFilter(v)}
              >
                {l}{" "}
                {
                  room.questions.filter(
                    (q) => q.mode === mode && q.status === v,
                  ).length
                }
              </button>
            ))}
          </div>
          <div className="queue">
            {room.questions
              .filter((q) => q.mode === mode && q.status === filter)
              .map((q) => (
                <article key={q.id}>
                  <small>
                    {q.author} · {q.source === "system" ? "系統" : "玩家投稿"}
                    {q.target &&
                      ` → 指定 ${room.members[q.target]?.name || "已離開玩家"}`}
                  </small>
                  <p>{q.text}</p>
                  {host && (
                    <div className="actions">
                      <button
                        onClick={() =>
                          run("moderate", { id: q.id, status: "approved" })
                        }
                      >
                        核准／恢復
                      </button>
                      {q.status === "approved" && (
                        <button
                          onClick={() => run("draw", { mode, turn, id: q.id })}
                        >
                          指定這題
                        </button>
                      )}
                      <button
                        onClick={() =>
                          run("moderate", { id: q.id, status: "hidden" })
                        }
                      >
                        隱藏
                      </button>
                      <button
                        onClick={() =>
                          run("moderate", { id: q.id, status: "played" })
                        }
                      >
                        已玩
                      </button>
                      <button
                        className="danger"
                        onClick={() => {
                          if (confirm("確定刪除這個題目？"))
                            void run("moderate", {
                              id: q.id,
                              status: "deleted",
                            });
                        }}
                      >
                        刪除
                      </button>
                    </div>
                  )}
                </article>
              ))}
            {!room.questions.some(
              (q) => q.mode === mode && q.status === filter,
            ) && <p className="empty">尚無題目</p>}
          </div>
        </section>
      )}
    </>
  );
}
function Reactions({
  target,
  room,
  uid,
  run,
}: {
  target: string;
  room: Room;
  uid: string;
  run: Run;
}) {
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [custom, setCustom] = useState("");
  const [invalid, setInvalid] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  function closeMenu() {
    setOpen(false);
    setEditing(false);
    setCustom("");
    setInvalid(false);
  }
  const [pending, setPending] = useState<string | null | undefined>();
  const entries = { ...room.reactions[target] };
  if (pending === null) delete entries[uid];
  else if (pending) entries[uid] = pending;
  const selected = entries[uid];
  const primary = selected || "👍";
  const choices = [
    "👍",
    ...(room.smileEnabled ? ["☺"] : []),
    "❤️",
    "😂",
    "😮",
    "😢",
    "😡",
  ];
  const wrap = useRef<HTMLDivElement>(null);
  const timer = useRef<number | undefined>(undefined);
  const start = useRef([0, 0]);
  const suppress = useRef(false);
  const cancel = () => window.clearTimeout(timer.current);
  useEffect(() => {
    const close = (e: PointerEvent) => {
      if (!wrap.current?.contains(e.target as Node)) closeMenu();
    };
    document.addEventListener("pointerdown", close);
    return () => {
      cancel();
      document.removeEventListener("pointerdown", close);
    };
  }, []);
  async function react(emoji: string) {
    const next = selected === emoji ? null : emoji;
    setPending(next);
    closeMenu();
    try {
      await run("react", { target, emoji: next });
    } finally {
      setPending(undefined);
    }
  }
  return (
    <div
      className="reaction-wrap"
      ref={wrap}
      onKeyDown={(e) => {
        if (e.key === "Escape") closeMenu();
      }}
    >
      {[
        ...new Set([primary, ...(open ? choices : Object.values(entries))]),
      ].map((emoji) => (
        <button
          type="button"
          key={emoji}
          aria-pressed={selected === emoji}
          {...(emoji === primary
            ? {
                title: selected
                  ? "點一下取消，長按換表情"
                  : "按一下讚，長按選表情",
                "aria-expanded": open,
                onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => {
                  if (!e.isPrimary || e.button !== 0) return;
                  cancel();
                  suppress.current = false;
                  start.current = [e.clientX, e.clientY];
                  e.currentTarget.setPointerCapture(e.pointerId);
                  timer.current = window.setTimeout(() => {
                    suppress.current = true;
                    setOpen(true);
                  }, 480);
                },
                onPointerMove: (e: React.PointerEvent<HTMLButtonElement>) => {
                  if (
                    e.currentTarget.hasPointerCapture(e.pointerId) &&
                    Math.hypot(
                      e.clientX - start.current[0],
                      e.clientY - start.current[1],
                    ) > 12
                  ) {
                    cancel();
                    suppress.current = true;
                  }
                },
                onPointerUp: cancel,
                onPointerCancel: cancel,
                onLostPointerCapture: cancel,
                onContextMenu: (e: React.MouseEvent) => {
                  e.preventDefault();
                  cancel();
                  setOpen(true);
                },
                onKeyDown: (e: React.KeyboardEvent) => {
                  if (e.key === "ArrowDown") {
                    e.preventDefault();
                    setOpen(true);
                  }
                },
              }
            : {})}
          onClick={(e) => {
            if (emoji === primary && suppress.current && e.detail !== 0) {
              suppress.current = false;
              return;
            }
            void react(emoji);
          }}
        >
          {emoji}{" "}
          <small>
            {Object.values(entries).filter((x) => x === emoji).length || ""}
          </small>
        </button>
      ))}
      {open && (
        <button
          type="button"
          aria-label="自訂表情"
          onClick={() => {
            flushSync(() => setEditing(true));
            input.current?.focus();
          }}
        >
          ＋
        </button>
      )}
      {open && editing && (
        <form
          className="custom-emoji"
          onSubmit={(e) => {
            e.preventDefault();
            const value = custom.trim();
            if (
              !value ||
              !/\p{Extended_Pictographic}|\p{Regional_Indicator}|\u20e3/u.test(
                value,
              ) ||
              (typeof Intl.Segmenter === "function" &&
                Array.from(new Intl.Segmenter().segment(value)).length !== 1)
            ) {
              setInvalid(true);
              return;
            }
            void react(value);
          }}
        >
          <input
            ref={input}
            aria-label="輸入一個 Emoji"
            placeholder="輸入或貼上 Emoji"
            autoComplete="off"
            enterKeyHint="done"
            maxLength={64}
            value={custom}
            onChange={(e) => {
              setCustom(e.target.value);
              setInvalid(false);
            }}
          />
          <button type="submit" disabled={!custom.trim()}>
            確定
          </button>
          {invalid && <small role="alert">請輸入一個 Emoji</small>}
        </form>
      )}
    </div>
  );
}
async function thumbnail(file: File) {
  if (file.size > 20 * 1024 * 1024) throw Error("圖片請小於 20 MB");
  const signature = await file.slice(0, 6).text();
  if (signature === "GIF87a" || signature === "GIF89a") {
    if (file.size > 5 * 1024 * 1024) throw Error("GIF 請小於 5 MB");
    return new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(Error("GIF 讀取失敗"));
      reader.readAsDataURL(file.slice(0, file.size, "image/gif"));
    });
  }
  const img = await createImageBitmap(file);
  try {
    const canvas = document.createElement("canvas");
    const scale = Math.min(1, 1200 / Math.max(img.width, img.height));
    canvas.width = Math.max(1, Math.round(img.width * scale));
    canvas.height = Math.max(1, Math.round(img.height * scale));
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "white";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    for (const quality of [0.85, 0.7, 0.5, 0.32]) {
      const data = canvas.toDataURL("image/jpeg", quality);
      if (data.startsWith("data:image/jpeg;base64,") && data.length < 950000)
        return data;
    }
    throw Error("圖片太大，請換一張");
  } finally {
    img.close();
  }
}
function SharedImage({ code, id }: { code: string; id: string }) {
  const [src, setSrc] = useState("");
  const [attempt, retry] = useState(0);
  useEffect(() => {
    let active = true;
    command("readImage", { code, id })
      .then((r) => {
        if (active)
          setSrc(
            r.image
              ? "data:image/" +
                  (r.format === "gif" || r.format === "webp"
                    ? r.format
                    : "jpeg") +
                  ";base64," +
                  r.image
              : "error",
          );
      })
      .catch(() => {
        if (active) setSrc("error");
      });
    return () => {
      active = false;
    };
  }, [code, id, attempt]);
  return (
    <div className="attachment">
      {src === "error" ? (
        <button
          onClick={() => {
            setSrc("");
            retry(attempt + 1);
          }}
        >
          重試載入圖片
        </button>
      ) : src ? (
        <img src={src} alt="留言圖片" />
      ) : (
        "圖片載入中…"
      )}
    </div>
  );
}
function Discussion({
  target,
  room,
  uid,
  run,
}: {
  target: string;
  room: Room;
  uid: string;
  run: Run;
}) {
  const [value, setValue] = useState("");
  const [preview, setPreview] = useState("");
  const [processing, setProcessing] = useState(false);
  const [issue, setIssue] = useState("");
  const picker = useRef<HTMLInputElement>(null);
  async function attach(file: File) {
    if (processing) return;
    if (!room.imageRoom) {
      setIssue("相簿與貼圖功能等待房間同步或後端更新");
      return;
    }
    setProcessing(true);
    setIssue("");
    try {
      setPreview(await thumbnail(file));
    } catch (e) {
      setIssue(
        e instanceof DOMException
          ? "無法讀取，請改選 JPG 或 PNG"
          : (e as Error).message,
      );
    } finally {
      setProcessing(false);
    }
  }
  return (
    <section className="discussion">
      <Reactions target={target} room={room} uid={uid} run={run} />
      {room.comments
        .filter((c) => c.target === target)
        .map((c) => (
          <div className="comment" key={c.id}>
            <small>{c.name}</small>
            {c.image && room.imageRoom && (
              <SharedImage code={room.imageRoom} id={c.id} />
            )}
            {c.text && <CommentBody text={c.text} />}{" "}
            <Reactions target={c.id} room={room} uid={uid} run={run} />
            {(c.uid === uid || room.host === uid) && (
              <button onClick={() => run("deleteComment", { id: c.id })}>
                刪除留言
              </button>
            )}
          </div>
        ))}
      {preview && (
        <div className="draft">
          <img src={preview} alt="待送出圖片" />
          <button
            type="button"
            onClick={() => {
              setPreview("");
              setIssue("");
            }}
          >
            移除圖片
          </button>
        </div>
      )}
      {issue && <p role="alert">{issue}</p>}
      {processing && <small>正在處理圖片…</small>}
      <input
        hidden
        ref={picker}
        type="file"
        accept="image/*"
        aria-label="選取照片"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) void attach(f);
        }}
      />
      <form
        onPaste={(e) => {
          const files = Array.from(e.clipboardData.files);
          const file =
            files.find((f) => f.type === "image/gif") ||
            files.find((f) => f.type.startsWith("image/"));
          if (file) {
            e.preventDefault();
            void attach(file);
          }
        }}
        className="comment-form"
        onSubmit={async (e) => {
          e.preventDefault();
          const message = value.trim();
          if (processing || (!preview && !message)) return;
          if (
            (await run(preview ? "imageComment" : "comment", {
              ...(preview ? { image: preview.split(",")[1] } : {}),
              target,
              text: message,
            })) !== false
          ) {
            setValue("");
            setPreview("");
            setIssue("");
          } else
            setIssue(
              preview.startsWith("data:image/gif")
                ? "GIF 送出失敗，請確認後端已更新"
                : "送出失敗，請重試",
            );
        }}
      >
        <button
          type="button"
          aria-label="加入圖片"
          disabled={processing}
          onClick={() =>
            room.imageRoom
              ? picker.current?.click()
              : setIssue("請先更新 Firebase 後端並重新整理")
          }
        >
          <svg
            width="22"
            height="22"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            aria-hidden="true"
          >
            <rect x="2" y="3" width="20" height="18" rx="4" />
            <circle cx="8" cy="9" r="2" />
            <path d="m3 18 5-5 4 4 5-7 5 6" />
          </svg>
        </button>
        <input
          aria-label="留言"
          maxLength={240}
          value={value}
          required={!preview}
          onChange={(e) => setValue(e.target.value)}
          placeholder={preview ? "加上文字…" : "留言或貼上圖片…"}
        />
        <button disabled={processing || (!preview && !value.trim())}>
          送出
        </button>
      </form>
    </section>
  );
}
function imageLink(value: string) {
  try {
    if (!/^https:\/\/\S+$/i.test(value)) return null;
    const url = new URL(value);
    return url.username || url.password ? null : url;
  } catch {
    return null;
  }
}
function CommentBody({ text }: { text: string }) {
  const [state, setState] = useState("open");
  const marked = text.startsWith("📷 ");
  const url = imageLink(marked ? text.slice(3) : text);
  if (!url || (!marked && !/\.(png|jpe?g|webp|gif|avif)$/i.test(url.pathname)))
    return <p>{text}</p>;
  return (
    <div className="attachment">
      {state === "open" ? (
        <img
          alt="留言圖片"
          referrerPolicy="no-referrer"
          src={url.href}
          onError={() => setState("error")}
        />
      ) : (
        <button onClick={() => setState("open")}>
          圖片載入失敗，重試 · {url.hostname}
        </button>
      )}
    </div>
  );
}
