<script>
  import { userData } from '../../stores/user.svelte.js';
  import '../../styles/settings.css';
  import ConnectionsSection from './ConnectionsSection.svelte';
  import AccountSection from './AccountSection.svelte';
  import LimitsSection from './LimitsSection.svelte';
  import SessionsSection from './SessionsSection.svelte';
  import ExtensionsSection from './ExtensionsSection.svelte';
  import ThemeSection from './ThemeSection.svelte';

  let user = $state(userData.user);

  async function refreshUser() {
    await userData.refresh();
    user = userData.user;
  }
</script>

<div class="page page-narrow settings-page">
  <header class="page-head">
    <h1 class="page-title">Settings</h1>
  </header>

  <ConnectionsSection {user} {refreshUser} />
  <AccountSection {user} {refreshUser} />
  <LimitsSection />
  <SessionsSection {user} />
  <ExtensionsSection {user} {refreshUser} />
  <ThemeSection />
</div>
