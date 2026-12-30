<script>
  import { tick } from 'svelte';
  import FlagIcon from '../../assets/flag.svg?raw';
  import { navigate } from '../router.js';

  let {
    username = '',
    displayName = '',
    avatarUrl = '',
    isAdmin = false,
    hasClub = false,
    page = 'home',
    loading = false,
    onsignout,
  } = $props();

  let avatarFailed = $state(false);
  let shownName = $derived(displayName || username);
  let showAvatar = $derived(Boolean(avatarUrl) && !avatarFailed);

  $effect.pre(() => {
    if (avatarUrl) avatarFailed = false;
  });

  let menuOpen = $state(false);
  let menuRoot = $state();
  let menuButton = $state();
  let menuList = $state();

  let navOpen = $state(false);
  let navRoot = $state();
  let navButton = $state();
  let navList = $state();

  const itemsIn = (list) => [...(list?.querySelectorAll('[role="menuitem"]') ?? [])];

  async function toggleMenu() {
    navOpen = false;
    menuOpen = !menuOpen;
    if (menuOpen) {
      await tick();
      itemsIn(menuList)[0]?.focus();
    }
  }

  async function toggleNav() {
    menuOpen = false;
    navOpen = !navOpen;
    if (navOpen) {
      await tick();
      const items = itemsIn(navList);
      (items.find((item) => item.getAttribute('aria-current')) ?? items[0])?.focus();
    }
  }

  function handleListKeydown(event) {
    if (event.key === 'Tab') {
      closeMenu();
      closeNav();
      return;
    }
    const items = itemsIn(event.currentTarget);
    const index = items.indexOf(document.activeElement);
    const moves = { ArrowDown: index + 1, ArrowUp: index - 1, Home: 0, End: items.length - 1 };
    if (!(event.key in moves) || !items.length) return;
    event.preventDefault();
    items[(moves[event.key] + items.length) % items.length].focus();
  }

  async function openFromKey(event, toggle, list) {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    event.preventDefault();
    await toggle();
    if (event.key === 'ArrowUp') itemsIn(list()).at(-1)?.focus();
  }

  const focusLeft = (event, root) => event.relatedTarget && !root.contains(event.relatedTarget);

  function closeMenu(returnFocus = false) {
    menuOpen = false;
    if (returnFocus) menuButton?.focus();
  }

  function closeNav(returnFocus = false) {
    navOpen = false;
    if (returnFocus) navButton?.focus();
  }

  function handleWindowClick(event) {
    if (menuOpen && !menuRoot.contains(event.target)) closeMenu();
    if (navOpen && !navRoot.contains(event.target)) closeNav();
  }

  function handleKeydown(event) {
    if (event.key !== 'Escape') return;
    if (menuOpen) closeMenu(true);
    if (navOpen) closeNav(true);
  }

  let links = $derived(
    [
      { page: 'home', href: '/', label: 'Spaces' },
      hasClub && { page: 'club', href: '/club', label: 'My club' },
      isAdmin && { page: 'admin', href: '/admin', label: 'Admin' },
    ].filter(Boolean),
  );

  function follow(event, href) {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    navigate(href);
  }

  function openPage(event, href) {
    closeNav();
    follow(event, href);
  }

  function openSettings(event) {
    closeMenu();
    follow(event, '/settings');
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
    <div class="header-end">
      {#if loading}
        <span class="account account-avatar placeholder" aria-hidden="true"></span>
      {:else}
        <nav class="header-nav" aria-label="Main">
          {#each links as link (link.page)}
            <a
              class="nav-link"
              href={link.href}
              aria-current={link.page === page ? 'page' : undefined}
              onclick={(e) => follow(e, link.href)}
            >
              {link.label}
            </a>
          {/each}
        </nav>
        <div class="nav-menu" bind:this={navRoot} onfocusout={(e) => navOpen && focusLeft(e, navRoot) && closeNav()}>
          <button
            type="button"
            class="nav-toggle"
            aria-label="Pages"
            aria-haspopup="menu"
            aria-expanded={navOpen}
            aria-controls="nav-panel"
            bind:this={navButton}
            onclick={toggleNav}
            onkeydown={(e) => !navOpen && openFromKey(e, toggleNav, () => navList)}
          >
            <svg class="menu-icon" viewBox="0 0 24 24" aria-hidden="true">
              {#if navOpen}
                <path d="M6 6l12 12M18 6L6 18" />
              {:else}
                <path d="M4 7h16M4 12h16M4 17h16" />
              {/if}
            </svg>
          </button>
          {#if navOpen}
            <div
              class="account-menu nav-panel"
              id="nav-panel"
              role="menu"
              aria-label="Pages"
              tabindex="-1"
              bind:this={navList}
              onkeydown={handleListKeydown}
            >
              {#each links as link (link.page)}
                <a
                  class="account-menu-item"
                  role="menuitem"
                  tabindex="-1"
                  href={link.href}
                  aria-current={link.page === page ? 'page' : undefined}
                  onclick={(e) => openPage(e, link.href)}
                >
                  {link.label}
                </a>
              {/each}
            </div>
          {/if}
        </div>
        <div class="account" bind:this={menuRoot} onfocusout={(e) => menuOpen && focusLeft(e, menuRoot) && closeMenu()}>
          <button
            type="button"
            class="account-button"
            aria-label={`Account menu for ${shownName}`}
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            aria-controls="account-menu"
            bind:this={menuButton}
            onclick={toggleMenu}
            onkeydown={(e) => !menuOpen && openFromKey(e, toggleMenu, () => menuList)}
          >
            {#if showAvatar}
              <img
                class="account-avatar account-photo"
                src={avatarUrl}
                alt=""
                width="40"
                height="40"
                referrerpolicy="no-referrer"
                onerror={() => (avatarFailed = true)}
              />
            {:else}
              <span class="account-avatar" aria-hidden="true">{(shownName || '?').slice(0, 1)}</span>
            {/if}
          </button>
          {#if menuOpen}
            <div
              class="account-menu"
              id="account-menu"
              role="menu"
              aria-label="Account"
              tabindex="-1"
              bind:this={menuList}
              onkeydown={handleListKeydown}
            >
              <p class="account-menu-name">{shownName}</p>
              <div class="account-menu-divider" role="separator"></div>
              <a
                class="account-menu-item"
                role="menuitem"
                tabindex="-1"
                href="/settings"
                aria-current={page === 'settings' ? 'page' : undefined}
                onclick={openSettings}
              >
                <svg class="menu-icon" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"
                  /><circle cx="12" cy="12" r="3" />
                </svg>
                Settings
              </a>
              <div class="account-menu-divider" role="separator"></div>
              <button
                type="button"
                class="account-menu-item account-menu-danger"
                role="menuitem"
                tabindex="-1"
                onclick={signOut}
              >
                <svg class="menu-icon" viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" /><path d="M16 17l5-5-5-5" /><path d="M21 12H9" />
                </svg>
                Sign out
              </button>
            </div>
          {/if}
        </div>
      {/if}
    </div>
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
    justify-content: space-between;
    align-items: center;
    gap: 16px;
    max-width: 1200px;
    margin: 0 auto;
  }

  .brand {
    display: inline-flex;
    align-items: center;
    gap: 10px;
    min-width: 0;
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
    overflow: hidden;
    font-size: var(--font-size-2xl);
    font-weight: bold;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .header-end {
    display: flex;
    flex: none;
    align-items: center;
    gap: 4px;
  }

  .header-nav {
    display: flex;
    align-items: center;
    gap: 4px;
  }

  .nav-link {
    position: relative;
    display: inline-flex;
    align-items: center;
    min-height: 36px;
    padding: 0 12px;
    border-radius: 999px;
    color: var(--ui-text-secondary);
    font-family:
      Phantom Sans,
      sans-serif;
    font-size: var(--font-size-base);
    font-weight: bold;
    white-space: nowrap;
    text-decoration: none;
    transition:
      background 0.15s ease-in-out,
      color 0.15s ease-in-out;
    -webkit-tap-highlight-color: transparent;
  }

  .nav-link::after {
    content: '';
    position: absolute;
    left: 50%;
    bottom: 2px;
    width: 16px;
    height: 3px;
    border-radius: 3px;
    background: var(--red);
    transform: translateX(-50%) scaleX(0);
    transition: transform 0.2s ease-out;
  }

  .nav-link:hover {
    background: var(--ui-hover);
    color: var(--ui-text);
  }

  .nav-link[aria-current='page'] {
    color: var(--ui-text);
  }

  .nav-link[aria-current='page']::after {
    transform: translateX(-50%) scaleX(1);
  }

  .nav-menu {
    position: relative;
    display: none;
  }

  .nav-toggle {
    display: inline-grid;
    place-items: center;
    width: 40px;
    height: 40px;
    padding: 0;
    border: none;
    border-radius: 50%;
    background: transparent;
    color: var(--ui-text);
    cursor: pointer;
    transition: background 0.15s ease-in-out;
    -webkit-tap-highlight-color: transparent;
  }

  .nav-toggle:hover,
  .nav-toggle[aria-expanded='true'] {
    background: var(--ui-hover);
  }

  .nav-toggle .menu-icon {
    width: 22px;
    height: 22px;
    pointer-events: none;
  }

  .nav-panel .account-menu-item {
    position: relative;
    padding-left: 18px;
  }

  .nav-panel .account-menu-item[aria-current='page']::before {
    content: '';
    position: absolute;
    top: 50%;
    left: 6px;
    width: 4px;
    height: 16px;
    border-radius: 4px;
    background: var(--red);
    transform: translateY(-50%);
  }

  .nav-link:focus-visible,
  .nav-toggle:focus-visible,
  .account-button:focus-visible,
  .account-menu-item:focus-visible {
    outline: 2px solid var(--ui-focus);
    outline-offset: 2px;
  }

  .account {
    position: relative;
    margin-left: 8px;
  }

  .account-button {
    display: inline-flex;
    padding: 0;
    border: none;
    border-radius: 50%;
    background: transparent;
    cursor: pointer;
    transition:
      transform 0.15s ease-out,
      box-shadow 0.15s ease-out;
    -webkit-tap-highlight-color: transparent;
  }

  .account-button:hover {
    transform: scale(1.06);
  }

  .account-button[aria-expanded='true'] {
    box-shadow: 0 0 0 3px color-mix(in srgb, var(--ui-text) 22%, transparent);
  }

  .account-avatar {
    display: inline-grid;
    place-items: center;
    flex: none;
    width: 40px;
    height: 40px;
    border-radius: 50%;
    background: var(--ui-surface-alt);
    color: var(--ui-text);
    font-family:
      Phantom Sans,
      sans-serif;
    font-size: var(--font-size-lg);
    font-weight: bold;
    text-transform: uppercase;
  }

  .account-photo {
    display: block;
    object-fit: cover;
  }

  .account-menu {
    position: absolute;
    top: calc(100% + 8px);
    right: 0;
    z-index: 20;
    min-width: 190px;
    padding: 6px;
    border: 1px solid var(--ui-border-soft);
    border-radius: 12px;
    background: var(--ui-panel);
    box-shadow: 0 12px 32px rgba(0, 0, 0, 0.16);
  }

  .account-menu-name {
    margin: 0;
    padding: 8px 10px 4px;
    overflow: hidden;
    color: var(--ui-text);
    font-size: var(--font-size-base);
    font-weight: bold;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .account-menu-item {
    display: flex;
    align-items: center;
    gap: 10px;
    width: 100%;
    padding: 8px 10px;
    border: none;
    border-radius: 8px;
    background: transparent;
    color: var(--ui-text);
    font-family:
      Phantom Sans,
      sans-serif;
    font-size: var(--font-size-base);
    font-weight: bold;
    text-align: left;
    text-decoration: none;
    cursor: pointer;
  }

  .account-menu-item:hover,
  .account-menu-item[aria-current='page'] {
    background: var(--ui-hover);
  }

  .account-menu-danger {
    color: var(--ui-danger);
  }

  .menu-icon {
    flex: none;
    width: 18px;
    height: 18px;
    fill: none;
    stroke: currentColor;
    stroke-width: 2;
    stroke-linecap: round;
    stroke-linejoin: round;
  }

  .account-menu-divider {
    height: 1px;
    margin: 6px 4px;
    background: var(--ui-border-soft);
  }

  @media (max-width: 768px) {
    .app-header {
      padding: 12px 16px;
    }
  }

  @media (max-width: 640px) {
    .header-nav {
      display: none;
    }

    .nav-menu {
      display: block;
    }

    .brand-name {
      font-size: var(--font-size-xl);
    }
  }
</style>
