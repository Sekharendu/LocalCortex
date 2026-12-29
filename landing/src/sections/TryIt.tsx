import { SectionHead } from "../components/Text";
import { DemoChat } from "../components/DemoChat";
import { demoMeta } from "../data/demo";

export function TryIt() {
  const when = demoMeta.recordedOn ? ` on ${demoMeta.recordedOn}` : "";
  return (
    <section id="try" className="sheet paper sheet-up try" data-theme="paper">
      <div className="wrap">
        <SectionHead n="02" title="Try it" tag="RECORDED, NOT LIVE" />
        <div className="try-grid">
          <h2 className="display">
            Ask about a deal nobody may know about. <span className="ink-gold">With files your employer won't let you paste into a chatbot.</span>
          </h2>
          <div className="try-copy">
            <p className="try-lead">
              A draft term sheet, a restructuring plan and board minutes for an acquisition that hasn't been announced. Many employers ban
              pasting files like these into AI chatbots. In LocalCortex the files stay on your computer, and for each answer only the few passages it
              needs are sent to the answer model. Ask something the files don't say and it tells you so instead of guessing.
            </p>
            <p className="try-note">
              Made-up sample files · {demoMeta.placeholder ? "placeholder answers, to be replaced by recorded ones" : `real answers recorded from LocalCortex${when}`}.
            </p>
          </div>
        </div>
        <DemoChat />
      </div>
    </section>
  );
}
