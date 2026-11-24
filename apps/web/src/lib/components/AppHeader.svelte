<script>
  import { tick } from 'svelte';
  import FlagIcon from '../../assets/flag.svg?raw';
  import { navigate } from '../router.js';

  let { username = '', displayName = '', avatarUrl = '', isAdmin = false, page = 'home', onsignout } = $props();

  let avatarFailed = $state(false);
  let shownName = $derived(displayName || username);
  let showAvatar = $derived(Boolean(avatarUrl) && !avatarFailed);

  $effect.pre(() => {
    if (avatarUrl) avatarFailed = false;
  });

  let menuOpen = $state(false);
  let menuRoot = $state();
  let menuButton = $state();
  let firstItem = $state();

  async function toggleMenu() {
    menuOpen = !menuOpen;
    if (menuOpen) {
      await tick();
      firstItem?.focus();
    }
  }

  function closeMenu(returnFocus = false) {
    menuOpen = false;
    if (returnFocus) menuButton?.focus();
  }

  function handleWindowClick(event) {
    if (menuOpen && !menuRoot.contains(event.target)) closeMenu();
  }

  function handleKeydown(event) {
    if (menuOpen && event.key === 'Escape') closeMenu(true);
  }

  let links = $derived(
    [
      { page: 'home', href: '/', label: 'Spaces' },
      { page: 'club', href: '/club', label: 'My club' },
      { page: 'settings', href: '/settings', label: 'Settings' },
      isAdmin && { page: 'admin', href: '/admin', label: 'Admin' },
    ].filter(Boolean),
  );

  function follow(event, href) {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    navigate(href);
  }

  function signOut() {
    closeMenu();
    onsignout?.();
  }
</script>

<svelte:window onclick={handleWindowClick} onkeydown={handleKeydown} />

<header class="app-header">
  <div class="app-header-inner">
    <a class="brand" href="/" onclick={(e) => follow(e, '/')}>
      <span class="brand-logo" aria-hidden="true">
        {@html FlagIcon}
      </span>
      <span class="brand-name">Hack Club Spaces</span>
    </a>
    <nav class="header-nav" aria-label="Main">
      {#each links as link (link.page)}
        <a
          class="nav-link"
          href={link.href}
          aria-current={link.page === page ? 'page' : undefined}
          onclick={(e) => follow(e, link.href)}>{link.label}</a
        >
      {/each}
      <div class="account" bind:this={menuRoot}>
        <button
          type="button"
          class="nav-link account-button"
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          aria-controls="account-menu"
          bind:this={menuButton}
          onclick={toggleMenu}
        >
          {#if showAvatar}
            <img
              class="account-avatar account-photo"
              src={avatarUrl}
              alt=""
              width="28"
              height="28"
              referrerpolicy="no-referrer"
              onerror={() => (avatarFailed = true)}
            />
          {:else}
            <span class="account-avatar" aria-hidden="true">{(shownName || '?').slice(0, 1)}</span>
          {/if}
          <span class="account-name">{shownName}</span>
          <svg
            viewBox="0 0 24 24"
            width="16"
            height="16"
            fill="none"
            stroke="currentColor"
            stroke-width="2.5"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg
          >
        </button>
        {#if menuOpen}
          <div class="account-menu" id="account-menu" role="menu" aria-label="Account">
            <p class="account-menu-label">Signed in as <strong>{username}</strong></p>
            <button type="button" class="account-menu-item" role="menuitem" bind:this={firstItem} onclick={signOut}
              >Sign out</button
            >
          </div>
        {/if}
      </div>
    </nav>
  </div>
</header>

<style>
  .app-header {
    padding: 16px 32px;
    border-bottom: 1px solid var(--ui-border-soft);
    background: var(--snow);
  }

  .app-header-inner {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    align-items: center;
    gap: 8px 24px;
    max-width: 1200px;
    margin: 0 auto;
  }

  .brand {
    display: inline-flex;
    align-items: center;
    gap: 10px;
    border-radius: 8px;
    color: var(--ui-text);
    text-decoration: none;
  }

  .brand:focus-visible {
    outline: 2px solid var(--ui-focus);
    outline-offset: 4px;
  }

  .brand-logo {
    display: inline-flex;
    color: var(--red);
    width: 32px;
    height: 32px;
  }

  .brand-logo :global(svg) {
    width: 100%;
    height: 100%;
    fill: currentColor !important;
  }

  .brand-name {
    font-size: var(--font-size-2xl);
    font-weight: bold;
  }

  .header-nav {
    display: flex;
    align-items: center;
    gap: 4px;
  }

  .nav-link {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    min-height: 36px;
    padding: 0 10px;
    border: none;
    border-radius: 8px;
    background: transparent;
    color: var(--ui-text-secondary);
    font-family:
      Phantom Sans,
      sans-serif;
    font-size: var(--font-size-base);
    font-weight: bold;
    white-space: nowrap;
    text-decoration: none;
    cursor: pointer;
    transition:
      background 0.15s ease-in-out,
      color 0.15s ease-in-out;
    -webkit-tap-highlight-color: transparent;
  }

  .nav-link:hover {
    background: var(--ui-hover);
    color: var(--ui-text);
  }

  .nav-link[aria-current='page'] {
    background: var(--ui-surface-alt);
    color: var(--ui-text);
    box-shadow: inset 0 -2px 0 var(--red);
  }

  .nav-link:focus-visible,
  .account-menu-item:focus-visible {
    outline: 2px solid var(--ui-focus);
    outline-offset: 2px;
  }

  .account {
    position: relative;
    margin-left: 4px;
  }

  .account-button {
    padding-left: 4px;
    color: var(--ui-text);
  }

  .account-button[aria-expanded='true'] {
    background: var(--ui-hover);
  }

  .account-avatar {
    display: inline-grid;
    place-items: center;
    width: 28px;
    height: 28px;
    border-radius: 50%;
    background: var(--ui-surface-alt);
    border: 1px solid var(--ui-border-soft);
    font-size: var(--font-size-md);
    text-transform: uppercase;
  }

  .account-photo {
    display: block;
    object-fit: cover;
  }

  .account-name {
    max-width: 160px;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .account-menu {
    position: absolute;
    top: calc(100% + 6px);
    right: 0;
    z-index: 20;
    min-width: 200px;
    padding: 6px;
    border: 1px solid var(--ui-border-soft);
    border-radius: 10px;
    background: var(--ui-panel);
    box-shadow: 0 12px 32px rgba(0, 0, 0, 0.16);
  }

  .account-menu-label {
    margin: 0;
    padding: 8px 10px;
    font-size: var(--font-size-sm);
    color: var(--ui-text-muted);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .account-menu-label strong {
    color: var(--ui-text);
  }

  .account-menu-item {
    display: block;
    width: 100%;
    padding: 8px 10px;
    border: none;
    border-radius: 6px;
    background: transparent;
    color: var(--ui-text);
    font-family:
      Phantom Sans,
      sans-serif;
    font-size: var(--font-size-base);
    font-weight: bold;
    text-align: left;
    cursor: pointer;
  }

  .account-menu-item:hover {
    background: var(--ui-hover);
  }

  @media (max-width: 768px) {
    .app-header {
      padding: 12px 16px;
    }
  }

  @media (max-width: 520px) {
    .header-nav {
      margin-left: -10px;
    }

    .account-name {
      display: none;
    }
  }
</style>
