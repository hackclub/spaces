<script>
  import { userData } from "../../stores/user.svelte";
  import "../../styles/settings.css";
  import ConnectionsSection from "./ConnectionsSection.svelte";
  import AccountSection from "./AccountSection.svelte";
  import LimitsSection from "./LimitsSection.svelte";
  import SessionsSection from "./SessionsSection.svelte";
  import ExtensionsSection from "./ExtensionsSection.svelte";
  import ThemeSection from "./ThemeSection.svelte";

  let user = userData.user;

  async function refreshUser() {
    await userData.refresh();
    user = userData.user;
  }
</script>

<div class="settings-page">
  <header class="page-head">
    <h1>Settings</h1>
    <p>Your connections, account, and what goes into your VS Code spaces.</p>
  </header>

  <ConnectionsSection {user} {refreshUser} />
  <AccountSection {user} {refreshUser} />
  <LimitsSection />
  <SessionsSection />
  <ExtensionsSection {user} {refreshUser} />
  <ThemeSection />
</div>

<style>
  .settings-page {
    max-width: 1040px;
    margin: 0 auto;
    padding: 32px 24px 48px;
    color: var(--ui-text);
  }

  .page-head {
    margin-bottom: 8px;
  }

  .page-head h1 {
    margin: 0;
    font-size: var(--font-size-4xl);
  }

  .page-head p {
    margin: 6px 0 0;
    font-size: var(--font-size-base);
    color: var(--ui-text-secondary);
  }

  @media (max-width: 560px) {
    .settings-page {
      padding: 24px 16px 40px;
    }
  }
</style>
