import { AppShell } from "@/components/layout/AppShell";
import { DeckMapApp } from "@/components/cyberdeck/DeckMapApp";

export default function MapsPage() {
  return (
    <AppShell fullWidth>
      <DeckMapApp />
    </AppShell>
  );
}
