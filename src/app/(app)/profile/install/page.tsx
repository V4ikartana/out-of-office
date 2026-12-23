import { PageHeader } from "@/components/shell/page";

export const metadata = { title: "Install" };

const IPHONE_STEPS = [
  "Open this site in Safari (other iPhone browsers can't install it).",
  "Tap the Share button: the square with an arrow pointing up.",
  "Scroll down and tap “Add to Home Screen”, then “Add”.",
  "Open OOO from your Home Screen. It runs full screen, like an app.",
];

export default function InstallPage() {
  return (
    <>
      <PageHeader label={{ plain: "Install the app", fun: "Onboarding, but useful" }}>
        <p className="text-muted">No app store, no update queue. It installs from the browser.</p>
      </PageHeader>
      <section aria-labelledby="iphone">
        <h2 id="iphone" className="mb-3 font-semibold">
          iPhone
        </h2>
        <ol className="space-y-3">
          {IPHONE_STEPS.map((step, i) => (
            <li key={step} className="flex gap-3 rounded-2xl border border-line bg-surface p-4">
              <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-accent text-sm font-semibold text-accent-ink">{i + 1}</span>
              <span>{step}</span>
            </li>
          ))}
        </ol>
        <p className="mt-3 text-sm text-muted">
          After installing, sign in once inside the app. iPhone keeps the installed app&apos;s sign-in separate from Safari&apos;s.
        </p>
      </section>
      <section aria-labelledby="android">
        <h2 id="android" className="mb-2 font-semibold">
          Android and desktop
        </h2>
        <p className="text-sm">In Chrome or Edge, use “Install app” from the menu or the install icon in the address bar.</p>
      </section>
    </>
  );
}
