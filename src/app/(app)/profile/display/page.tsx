import { PageHeader } from "@/components/shell/page";
import { PrefsForm } from "./prefs-form";

export const metadata = { title: "Display and accessibility" };

export default function DisplayPage() {
  return (
    <>
      <PageHeader label={{ plain: "Display and accessibility", fun: "Ergonomic assessment" }}>
        <p className="text-muted">Language, text size, motion, sound and contrast for this device.</p>
      </PageHeader>
      <PrefsForm />
    </>
  );
}
