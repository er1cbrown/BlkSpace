import { useState } from "react";
import { Link } from "wouter";
import { AppShell } from "@/components/layout/AppShell";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  IEEE_ETHICS_PRINCIPLES,
  NO_PHI_POLICY,
  claimLevelLabel,
  declareInstitutionalClaim,
  hasEthicsAck,
  loadInstitutionalClaim,
  type InstitutionalRole,
} from "@/lib/identity-ethics";
import { canSendSecureDm } from "@/lib/secure-dm";
import { YardChannelDesk } from "@/components/community/YardChannelDesk";
import { getCurrentHandle } from "@/lib/auth";
import { loadUiPrefs } from "@/lib/ui-prefs";
import { useGuestMode } from "@/lib/guest-mode";
import { GuestCTA } from "@/components/social/GuestCTA";
import { ExperimentalMessagingWarning } from "@/components/ui/experimental-messaging-warning";
import { AlertTriangle, Hash, Shield } from "lucide-react";
import { toast } from "sonner";

/**
 * Handle-based secure messaging + ethical identity.
 * Faculty and students use the same handle identity; no fake SSO.
 */
export default function MessagesPage() {
  const { isGuest } = useGuestMode();
  const me = getCurrentHandle();
  const [phiAck, setPhiAck] = useState(false);
  const [ethicalAck, setEthicalAck] = useState(hasEthicsAck());
  const [claim, setClaim] = useState(() => loadInstitutionalClaim(me));
  const [showEthics, setShowEthics] = useState(!hasEthicsAck());
  const [inst, setInst] = useState(claim?.institution || "");
  const [role, setRole] = useState<InstitutionalRole>(claim?.role || "faculty");
  const [domain, setDomain] = useState(claim?.emailDomain || "");
  const [contactEmail, setContactEmail] = useState(claim?.contactEmail || "");

  if (isGuest) {
    return (
      <AppShell>
        <GuestCTA fullPage />
      </AppShell>
    );
  }

  const saveClaim = () => {
    try {
      if (!me) throw new Error("Sign in required");
      const c = declareInstitutionalClaim({
        handle: me,
        institution: inst,
        role,
        emailDomain: domain,
        contactEmail,
        noPhiAck: phiAck,
        ethicalAck: ethicalAck,
      });
      setClaim(c);
      setEthicalAck(true);
      setPhiAck(true);
      setShowEthics(false);
      toast.success(
        `Identity claim saved · ${claimLevelLabel(c.claimLevel)} (not campus SSO)`,
      );
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    }
  };

  const gate = canSendSecureDm();
  const yardId = (loadUiPrefs().homeYardId || "tsu").toLowerCase();

  return (
    <AppShell wide>
      <div className="space-y-4 max-w-4xl">
        <div className="flex flex-wrap items-center gap-2">
          <Hash className="w-6 h-6 text-primary" />
          <h1 className="text-2xl font-bold">Channels</h1>
          <Badge variant="outline">Handle identity</Badge>
          {claim && (
            <Badge className="bg-violet-600/90 text-white text-xs capitalize">
              {claim.role} · {claimLevelLabel(claim.claimLevel)}
            </Badge>
          )}
        </div>
        <p className="text-sm text-muted-foreground max-w-2xl">
          Lines stay in {yardId}. #general, #events, and #study-hall are open,
          and a new channel joins the same list. Anyone on this yard can read
          the scroll. Clinical text is refused. Institutional tags are{" "}
          <strong className="text-foreground">
            self-attested or domain-declared
          </strong>{" "}
          — not fake SSO until a real campus IdP is connected.
        </p>

        <ExperimentalMessagingWarning />

        <Card className="border-amber-600/30 bg-amber-950/10">
          <CardContent className="p-3 text-xs space-y-1">
            <p className="font-medium text-amber-100 flex items-center gap-1">
              <AlertTriangle className="w-3.5 h-3.5" />
              {NO_PHI_POLICY.title}
            </p>
            <p className="text-muted-foreground">{NO_PHI_POLICY.body}</p>
          </CardContent>
        </Card>

        {(showEthics || !gate.ok) && (
          <Card className="border-primary/25">
            <CardHeader className="pb-2">
              <CardTitle className="text-sm flex items-center gap-2">
                <Shield className="w-4 h-4 text-primary" />
                Ethical identity & IEEE-aligned principles
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="grid sm:grid-cols-2 gap-2">
                {IEEE_ETHICS_PRINCIPLES.map((p) => (
                  <div
                    key={p.id}
                    className="rounded-lg border border-border/60 p-2 text-[11px]"
                  >
                    <p className="font-medium">{p.title}</p>
                    <p className="text-muted-foreground mt-0.5">{p.body}</p>
                  </div>
                ))}
              </div>
              <div className="grid sm:grid-cols-2 gap-2">
                <div className="space-y-1">
                  <Label className="text-xs">Institution</Label>
                  <Input
                    value={inst}
                    onChange={(e) => setInst(e.target.value)}
                    placeholder="Meharry / Private University …"
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Role</Label>
                  <select
                    className="h-9 w-full rounded-md border bg-background text-sm px-2"
                    value={role}
                    onChange={(e) =>
                      setRole(e.target.value as InstitutionalRole)
                    }
                  >
                    {(
                      [
                        "faculty",
                        "student",
                        "staff",
                        "partner",
                        "other",
                      ] as InstitutionalRole[]
                    ).map((r) => (
                      <option key={r} value={r}>
                        {r}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">
                    Institutional email domain (declared, not SSO)
                  </Label>
                  <Input
                    value={domain}
                    onChange={(e) => setDomain(e.target.value)}
                    placeholder="meharry.edu"
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">
                    Contact email (org-lead use only, optional)
                  </Label>
                  <Input
                    value={contactEmail}
                    onChange={(e) => setContactEmail(e.target.value)}
                    placeholder="you@institution.edu"
                    type="email"
                  />
                </div>
              </div>
              <label className="flex gap-2 text-xs cursor-pointer">
                <input
                  type="checkbox"
                  checked={phiAck}
                  onChange={(e) => setPhiAck(e.target.checked)}
                />
                I will never send PHI / clinical secrets on BKSPC
              </label>
              <label className="flex gap-2 text-xs cursor-pointer">
                <input
                  type="checkbox"
                  checked={ethicalAck}
                  onChange={(e) => setEthicalAck(e.target.checked)}
                />
                I acknowledge the ethical principles (IEEE-aligned, honesty
                about claim levels)
              </label>
              <Button
                size="sm"
                disabled={!phiAck || !ethicalAck || !inst.trim()}
                onClick={saveClaim}
              >
                Save ethical identity claim
              </Button>
            </CardContent>
          </Card>
        )}

        <YardChannelDesk yardId={yardId} />
        <div className="flex flex-wrap gap-2">
          <Link href="/connect/inbox">
            <Button size="sm" variant="outline">
              Lead inbox
            </Button>
          </Link>
          <Link href="/faculty">
            <Button size="sm" variant="ghost">
              Faculty Desk
            </Button>
          </Link>
        </div>
      </div>
    </AppShell>
  );
}
