<script>
  import { createEventDispatcher } from "svelte";
  import { currentTheme } from "../../stores/theme.js";
  import { themes } from "../../themes.js";
  import FlagIcon from "../../assets/flag.svg?raw";

  export let username = "";
  export let isAdmin = false;

  const dispatch = createEventDispatcher();

  $: logoColor = (() => {
    const theme = themes[$currentTheme];
    if (theme && theme.colors["--red"]) {
      return theme.colors["--red"];
    }
    return "#ec3750";
  })();
</script>

<header class="dashboard-header">
  <div class="header-content">
    <div class="dashboard-logo" style="color: {logoColor}">
      {@html FlagIcon}
    </div>
    <div>
      <h1 class="dashboard-title">Hack Club Spaces</h1>
      <p class="welcome-text">Welcome, {username}!</p>
    </div>
  </div>
  <div class="header-actions">
    {#if isAdmin}
      <button class="admin-button" on:click={() => dispatch("admin")}>Admin</button>
    {/if}
    <button class="clubs-button" on:click={() => dispatch("clubs")}>My Club</button>
    <button class="settings-button" on:click={() => dispatch("settings")}>Settings</button
    >
    <button class="signout-button" on:click={() => dispatch("signout")}>Sign Out</button>
  </div>
</header>
