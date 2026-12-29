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
            Files you'd never paste <span className="ink-gold">into a chatbot.</span>
          </h2>
          <div className="try-copy">
            <p className="try-lead">
              An unannounced acquisition: term sheet, restructuring plan, board minutes. Only the passages each answer needs are sent. Ask something
              they don't cover and it says so.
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
