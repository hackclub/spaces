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
    import "./stores/theme.svelte.js";
    import HackatimePrompt from "./lib/HackatimePrompt.svelte";
    import ConfirmDialog from "./lib/components/ConfirmDialog.svelte";
    import AppHeader from "./lib/components/AppHeader.svelte";

    import { userData } from "./stores/user.svelte";

    const loadAdminPanel = () => import("./lib/admin/AdminPanel.svelte");

    let ready = $state(false);
    let isAuthenticated = $state(false);
    let spaces = $state([]);
    let hackatimePromptClosed = $state(false);
    let sessionEnded = $state(false);

    let signedIn = $derived(isAuthenticated && Boolean(userData.user));
    let route = $derived(matchRoute($url));
    let page = $derived(route?.page);

    $effect.pre(() => {
        if (ready) {
            if (!route) navigate("/", { replace: true });
            else if (signedIn && route.access === "guest") navigate("/", { replace: true });
            else if (signedIn && page === "admin" && !userData.user.is_admin) navigate("/", { replace: true });
        }
    });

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

    $effect.pre(() => {
        if (page === "home" && !signedIn) sessionEnded = false;
    });
</script>

<main>
    {#if ready && signedIn}
        {#if userData.user.hackatime_prompt && !hackatimePromptClosed && page !== "settings"}
            <HackatimePrompt onclose={() => (hackatimePromptClosed = true)} />
        {/if}
        <AppHeader
            {page}
            username={userData.user.username}
            isAdmin={userData.user.is_admin}
            onsignout={handleSignOut}
        />
        {#if page === "admin" && userData.user.is_admin}
            {#await loadAdminPanel() then { default: AdminPanel }}
                {#key userData.user}
                    <AdminPanel url={$url} {navigate} />
                {/key}
            {/await}
        {:else if page === "settings"}
            <Settings />
        {:else if page === "club"}
            <Clubs />
        {:else if page === "home"}
            <Dashboard bind:spaces onsettings={() => navigate("/settings")} />
        {/if}
    {:else if ready}
        {#if sessionEnded}
            <p class="session-notice" role="status">Your session ended. Sign in again.</p>
        {/if}
        {#if page === "club-signin"}
            <ClubMemberAuth
                onauthenticated={handleAuthenticated}
                onback={() => navigate("/signin")}
            />
        {:else if page === "home"}
            <Landing ongetstarted={() => navigate("/signin")} />
        {:else if route}
            <Auth
                onauthenticated={handleAuthenticated}
                onclubmember={() => navigate("/signin/club")}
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
        font-size: var(--font-size-base);
        font-weight: bold;
        box-shadow: 0 6px 24px rgba(0, 0, 0, 0.12);
    }

    @media (max-width: 768px) {
        .session-notice {
            bottom: 16px;
            left: 50%;
        }
    }
</style>
