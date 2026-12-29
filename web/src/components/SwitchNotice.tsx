import { useState } from "react";
import { sendWantMore } from "../api";
import { useUsage } from "../state/usage";
import { FALLBACK_MODEL, switchReason } from "../lib/modelSwitch";
import { CloseIcon } from "./Icons";

const CLOSED_KEY = "localcortex.switchNoticeClosed";
const ANSWERED_KEY = "localcortex.wantMoreAnswered";

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Storage blocked: the notice comes back on the next page load.
  }
}

const TEXT = {
  user: {
    title: "You've used today's 3 Gemma questions.",
    body: [
      "LocalCortex runs on a free service with a daily limit, so I have to share it between everyone. Sorry for the inconvenience!",
      "Granite will answer for now. It's a little inaccurate, so check anything important. Gemma is back tomorrow.",
    ],
  },
  everyone: {
    title: "Gemma is taking a break for today.",
    body: [
      "Lots of people are using LocalCortex right now, and it runs on a free service with a daily limit. Sorry for the inconvenience!",
      "Granite will answer until tomorrow. It's a little inaccurate, so check anything important.",
    ],
  },
};

/**
 * The top edge of the message box once answers have moved to Granite. It never blocks typing, and
 * closing it hides it for the rest of the day. A yes or no swaps the text for a thank-you, and
 * only that answer is sent. `model` is the user's own pick: someone who chose Granite anyway has
 * lost nothing, so they see no notice.
 */
export function SwitchNotice({ model }: { model: string }) {
  const { usage } = useUsage();
  const today = new Date().toDateString();
  const [closedOn, setClosedOn] = useState(() => read(CLOSED_KEY));
  const [askedBefore] = useState(() => read(ANSWERED_KEY) !== null);
  const [answer, setAnswer] = useState<"idle" | "sending" | "yes" | "no" | "error">("idle");

  const reason = switchReason(usage);
  if (!reason || model === FALLBACK_MODEL || closedOn === today) return null;

  async function reply(want: boolean) {
    setAnswer("sending");
    try {
      await sendWantMore(want);
      write(ANSWERED_KEY, new Date().toISOString());
      setAnswer(want ? "yes" : "no");
    } catch {
      setAnswer("error");
    }
  }

  const answered = answer === "yes" || answer === "no";
  const limit = usage?.premium?.limit ?? 3;
  const title = reason === "user" ? TEXT.user.title.replace("3 Gemma questions", limit === 1 ? "Gemma question" : `${limit} Gemma questions`) : TEXT.everyone.title;
  return (
    <section className="switch-notice" aria-label="Answer model changed">
      <div className="switch-notice-text" role="status">
        {!answered && (
          <>
            <p>
              <strong>{title}</strong>
            </p>
            {TEXT[reason].body.map((paragraph) => (
              <p key={paragraph}>{paragraph}</p>
            ))}
          </>
        )}
        {answer === "yes" && <p>Thank you! I'm building LocalCortex on my own, so this really helps me know what matters to you.</p>}
        {answer === "no" && <p>Thanks, noted.</p>}
        {answer === "error" && <p className="usage-danger">Couldn't save that. Try again.</p>}
      </div>
      {!askedBefore && !answered && (
        <div className="switch-notice-ask">
          <span>Would you want more Gemma?</span>
          <button type="button" className="switch-notice-btn" disabled={answer === "sending"} onClick={() => void reply(true)}>
            Yes, I'd want more
          </button>
          <button type="button" className="switch-notice-btn" disabled={answer === "sending"} onClick={() => void reply(false)}>
            No, this is fine
          </button>
        </div>
      )}
      <button
        type="button"
        className="icon-btn icon-btn-sm switch-notice-close"
        aria-label="Close"
        onClick={() => {
          write(CLOSED_KEY, today);
          setClosedOn(today);
        }}
      >
        <CloseIcon width={14} height={14} />
      </button>
    </section>
  );
}
