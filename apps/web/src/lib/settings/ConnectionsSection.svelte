<script>
  import { onMount } from 'svelte';
  import HackClubConnection from './HackClubConnection.svelte';
  import HackatimeConnection from './HackatimeConnection.svelte';
  import GitHubConnection from './GitHubConnection.svelte';
  import ClubConnection from './ClubConnection.svelte';

  let { user, refreshUser } = $props();

  const params = new URLSearchParams(window.location.hash.slice(1));

  let primaryConnection = $derived(
    !user.hackclub_id ? 'hackclub' : !user.hackatime_linked && user.hackatime_available ? 'hackatime' : 'github',
  );

  onMount(() => {
    if (
      params.has('hackatime') ||
      params.get('hackatime_error') ||
      params.has('github') ||
      params.get('github_error')
    ) {
      history.replaceState(null, '', window.location.pathname + window.location.search);
    }
  });
</script>

<section class="settings-section" aria-labelledby="connections-heading">
  <div class="section-intro">
    <h2 id="connections-heading">Connections</h2>
  </div>

  <div class="settings-panel">
    <HackClubConnection {user} {refreshUser} />
    <HackatimeConnection {user} {refreshUser} {params} primary={primaryConnection === 'hackatime'} />
    <GitHubConnection {user} {refreshUser} {params} primary={primaryConnection === 'github'} />
    <ClubConnection {user} {refreshUser} />
  </div>
</section>
