<script>
    import { onMount } from "svelte";
    import Landing from "./lib/Landing.svelte";
    import Auth from "./lib/Auth.svelte";
    import ClubMemberAuth from "./lib/ClubMemberAuth.svelte";
    import Dashboard from "./lib/dashboard/Dashboard.svelte";
    import Settings from "./lib/settings/Settings.svelte";
    import Clubs from "./lib/clubs/Clubs.svelte";
    import { onUnauthorized } from "./lib/api/client.js";
    import { signOut } from "./lib/api/users.js";
    import { url, navigate, matchRoute, handleOAuthReturn } from "./lib/router.js";
    import { applyTheme, currentTheme } from "./stores/theme.js";
    import { get } from "svelte/store";
    import HackatimePrompt from "./lib/HackatimePrompt.svelte";
    import ConfirmDialog from "./lib/components/ConfirmDialog.svelte";

    import { userData } from "./stores/user.svelte";

    const loadAdminPanel = () => import("./lib/admin/AdminPanel.svelte");

    let ready = false;
    let isAuthenticated = false;
    let spaces = [];
    let hackatimePromptClosed = false;
    let sessionEnded = false;

    $: signedIn = isAuthenticated && Boolean(userData.user);
    $: route = matchRoute($url);
    $: page = route?.page;

    $: if (ready) {
        if (!route) navigate("/", { replace: true });
        else if (signedIn && route.access === "guest") navigate("/", { replace: true });
        else if (signedIn && page === "admin" && !userData.user.is_admin) navigate("/", { replace: true });
    }

    onMount(() =>
        onUnauthorized(() => {
            if (isAuthenticated) {
                isAuthenticated = false;
                spaces = [];
                sessionEnded = true;
                if (page === "home") navigate("/signin");
            }
        }),
    );

    onMount(async () => {
        applyTheme(get(currentTheme));
        isAuthenticated = await userData.refresh();
        handleOAuthReturn(isAuthenticated);
        ready = true;
    });

    async function handleAuthenticated() {
        isAuthenticated = await userData.refresh();
        if (isAuthenticated) sessionEnded = false;
        if (isAuthenticated && route?.access === "guest") navigate("/", { replace: true });
    }

    async function handleSignOut() {
        try {
            await signOut();
        } catch (err) {
            console.error("Sign out error:", err);
        }

        isAuthenticated = false;
        spaces = [];
        navigate("/signin");
    }

    $: if (page === "home" && !signedIn) sessionEnded = false;
</script>

<main>
    {#if ready && signedIn}
        {#if userData.user.hackatime_prompt && !hackatimePromptClosed && page !== "settings"}
            <HackatimePrompt on:close={() => (hackatimePromptClosed = true)} />
        {/if}
        {#if page === "admin" && userData.user.is_admin}
            <div class="nav-header">
                <button on:click={() => navigate("/")}
                    >Dashboard</button
                >
            </div>
            {#await loadAdminPanel() then { default: AdminPanel }}
                {#key userData.user}
                    <svelte:component this={AdminPanel} url={$url} {navigate} />
                {/key}
            {/await}
        {:else if page === "settings"}
            <div class="nav-header">
                <button on:click={() => navigate("/")}
                    >Dashboard</button
                >
            </div>
            <Settings />
        {:else if page === "club"}
            <div class="nav-header">
                <button on:click={() => navigate("/")}
                    >Dashboard</button
                >
            </div>
            <Clubs />
        {:else if page === "home"}
            <Dashboard
                bind:spaces
                username={userData.user.username}
                isAdmin={userData.user.is_admin}
                on:signout={handleSignOut}
                on:settings={() => navigate("/settings")}
                on:clubs={() => navigate("/club")}
                on:admin={() => navigate("/admin")}
            />
        {/if}
    {:else if ready}
        {#if sessionEnded}
            <p class="session-notice" role="status">Your session ended. Sign in again.</p>
        {/if}
        {#if page === "club-signin"}
            <ClubMemberAuth
                on:authenticated={handleAuthenticated}
                on:back={() => navigate("/signin")}
            />
        {:else if page === "home"}
            <Landing on:getstarted={() => navigate("/signin")} />
        {:else if route}
            <Auth
                on:authenticated={handleAuthenticated}
                on:clubmember={() => navigate("/signin/club")}
            />
        {/if}
    {/if}
</main>

<ConfirmDialog />

<style>
    main {
        position: relative;
        width: 100%;
        min-height: 100vh;
        box-sizing: border-box;
    }

    .session-notice {
        position: fixed;
        bottom: 24px;
        left: 25%;
        z-index: 10;
        transform: translateX(-50%);
        width: max-content;
        max-width: calc(100% - 32px);
        margin: 0;
        padding: 10px 16px;
        border: 2px solid var(--ui-border);
        border-radius: 10px;
        background: var(--ui-panel);
        color: var(--ui-text);
        font-size: 15px;
        font-weight: bold;
        box-shadow: 0 6px 24px rgba(0, 0, 0, 0.12);
    }

    @media (max-width: 768px) {
        .session-notice {
            bottom: 16px;
            left: 50%;
        }
    }

    .nav-header {
        padding: 10px 20px;
        background-color: var(--snow);
        border-bottom: 1px solid var(--smoke);
    }

    .nav-header button {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        padding: 6px 10px;
        margin-left: -10px;
        background: transparent;
        color: var(--ui-text);
        border: none;
        border-radius: 8px;
        font-size: 14px;
        font-weight: 700;
        cursor: pointer;
        transition: background-color 0.15s ease;
    }

    .nav-header button::before {
        content: "←";
    }

    .nav-header button:hover {
        background: var(--ui-hover);
    }

    .nav-header button:focus-visible {
        outline: 2px solid var(--blue);
        outline-offset: 2px;
    }

</style>
