import { useState, type ReactElement } from "react";
import { Button, SettingsPanel, SettingsRow, SettingsSection } from "@rightplace/ui";
import type { AppletCtx } from "@rightplace/applet-sdk/v2";
import { Tip } from "./Tip.js";

const SESSIONS_ROUTE = "/settings/browser-sessions";
const TOO_OLD = "Update RightPlace to use this here.";

/** "Browser" in this Browser's settings window. What it opens belongs to RightPlace, and every
 *  Browser of the person shares it: one history, one set of sign-ins. */
export default function BrowserSettings({ ctx }: { ctx: AppletCtx }): ReactElement {
  const [error, setError] = useState<string | null>(null);
  const { browserView, navigation } = ctx.sdk;
  const manageData = browserView?.manageData;
  const manageLogins = browserView?.logins?.manage;
  const openRoute = navigation?.setActiveRoute;

  const run = (work: Promise<unknown>) => {
    setError(null);
    work.catch(() => setError(TOO_OLD));
  };

  return (
    <SettingsPanel title="Browser" description="These settings are the same for all your Browsers." className="page-browser-settings">
      {error && <div className="page-browser-settings__error mb-4">{error}</div>}
      <SettingsSection title="Data">
        <SettingsRow className="page-browser-settings__data" label="History and sites" description="Pages you visited, cookies and site data.">
          <Tip label={TOO_OLD} hidden={!!manageData}>
            <Button variant="outline" size="sm" disabled={!manageData}
              onClick={() => manageData && run(manageData({ view: "history" }))}>Manage</Button>
          </Tip>
        </SettingsRow>
        <SettingsRow className="page-browser-settings__import" label="Import from another browser" description="Bring what you have in Chrome, Edge, Brave, Arc or Firefox on this computer." last>
          <Tip label={TOO_OLD} hidden={!!manageData}>
            <Button variant="outline" size="sm" disabled={!manageData}
              onClick={() => manageData && run(manageData({ view: "import" }))}>Import</Button>
          </Tip>
        </SettingsRow>
      </SettingsSection>
      <SettingsSection title="Sign-ins and agents">
        <SettingsRow className="page-browser-settings__logins" label="Saved logins" description="User names and passwords, kept on this computer only.">
          <Tip label={TOO_OLD} hidden={!!manageLogins}>
            <Button variant="outline" size="sm" disabled={!manageLogins}
              onClick={() => manageLogins && run(manageLogins())}>Manage</Button>
          </Tip>
        </SettingsRow>
        <SettingsRow className="page-browser-settings__sessions" label="Private mode and agent access" description="Whether pages keep anything, and where agents may work." last>
          <Tip label={TOO_OLD} hidden={!!openRoute}>
            <Button variant="outline" size="sm" disabled={!openRoute}
              onClick={() => openRoute && run(Promise.resolve(openRoute(SESSIONS_ROUTE)))}>Open</Button>
          </Tip>
        </SettingsRow>
      </SettingsSection>
    </SettingsPanel>
  );
}
