<script>
  import { hackClubLoginUrl } from './api/oauth.js';
  import { navigate } from './router.js';
  import AuthShell from './components/AuthShell.svelte';
  import FlagIcon from '../assets/flag.svg?raw';

  function go(event, path) {
    event.preventDefault();
    navigate(path);
  }
</script>

<AuthShell title="Create a Spaces account">
  <button
    class="btn btn-primary btn-lg btn-block hackclub-button"
    type="button"
    onclick={() => (window.location.href = hackClubLoginUrl())}
  >
    <span class="hackclub-icon" aria-hidden="true">{@html FlagIcon}</span>
    Continue with Hack Club
  </button>

  <div class="divider"><span>or</span></div>

  <div class="auth-choices">
    <a class="auth-choice" href="/signin/club" onclick={(event) => go(event, '/signin/club')}>
      <span class="auth-choice-title">I'm a club member</span>
    </a>
    <a class="auth-choice" href="/join" onclick={(event) => go(event, '/join')}>
      <span class="auth-choice-title">I'm at an event</span>
    </a>
  </div>

  <p class="auth-mode-switch">
    Already have an account? <a class="link-button" href="/signin" onclick={(event) => go(event, '/signin')}>Sign in</a>
  </p>
</AuthShell>
