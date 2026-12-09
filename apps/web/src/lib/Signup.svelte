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

<AuthShell title="Create a Spaces account" subtitle="You'll pick your username once you're in.">
  <button
    class="btn btn-primary btn-lg btn-block hackclub-button"
    type="button"
    onclick={() => (window.location.href = hackClubLoginUrl())}
  >
    <span class="hackclub-icon" aria-hidden="true">{@html FlagIcon}</span>
    Continue with Hack Club
  </button>
  <p class="method-hint">Works for anyone. It's also how you verify your identity to use Spaces.</p>

  <div class="divider"><span>or</span></div>

  <div class="auth-choices">
    <a class="auth-choice" href="/signin/club" onclick={(event) => go(event, '/signin/club')}>
      <span class="auth-choice-title">I'm in a Hack Club club</span>
      <span class="auth-choice-text">Sign up with the email your club leader added you with.</span>
    </a>
    <a class="auth-choice" href="/join" onclick={(event) => go(event, '/join')}>
      <span class="auth-choice-title">I'm at an event</span>
      <span class="auth-choice-text">Use the code your event's organizers gave you.</span>
    </a>
  </div>

  <p class="auth-mode-switch">
    Already have an account? <a class="link-button" href="/signin" onclick={(event) => go(event, '/signin')}>Sign in</a>
  </p>
</AuthShell>
