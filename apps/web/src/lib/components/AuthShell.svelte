<script>
  let { title, subtitle = '', verify = false, banner = true, children } = $props();

  import AuthPhoto from './AuthPhoto.svelte';
  import '../../styles/auth.css';
  import FlagIcon from '../../assets/flag.svg?raw';
</script>

<div class="auth-page">
  {#if banner}
    <a href="https://hackclub.com/">
      <img class="flag-banner" src="https://assets.hackclub.com/flag-orpheus-top.svg" alt="Hack Club" />
    </a>
  {/if}

  <div class="auth-container" class:verify-mode={verify}>
    <div class="auth-panel auth-form-panel">
      <div class="auth-form-content">
        <div class="auth-header">
          <div class="auth-logo" role="img" aria-label="Hack Club">{@html FlagIcon}</div>
          <h1 class="auth-title">{title}</h1>
          {#if subtitle}<p class="auth-subtitle">{subtitle}</p>{/if}
        </div>

        {@render children()}
      </div>
    </div>

    <div class="auth-panel auth-image-panel">
      <div class="auth-image-content">
        <AuthPhoto />
        <div class="image-caption">
          Hackers at <a href="https://shipwrecked.hackclub.com" target="_blank" rel="noopener noreferrer">
            Shipwrecked
          </a>, 2025
        </div>
      </div>
    </div>
  </div>
</div>
