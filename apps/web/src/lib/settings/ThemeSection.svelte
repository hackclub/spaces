<script>
  import { themes } from '../../themes.js';
  import { theme } from '../../stores/theme.svelte.js';

  const THEME_PREVIEWS = {
    darkGradient: 'linear-gradient(135deg, #0a0f1a 0%, #1a2a3a 50%, #0f1a2a 100%)',
    lgbtq: 'var(--rainbow-band) top / 100% 4px no-repeat, var(--rainbow-glows)',
    sunset: 'var(--sunset-glow)',
  };
</script>

<section class="settings-section" aria-labelledby="appearance-heading">
  <div class="section-intro">
    <h2 id="appearance-heading">Appearance</h2>
    <p>Pick a theme for Spaces.</p>
  </div>

  <div class="settings-panel">
    <div class="row row-stack">
      <div class="theme-grid" role="radiogroup" aria-labelledby="appearance-heading">
        {#each Object.entries(themes) as [key, option] (key)}
          <button
            type="button"
            class="theme-card"
            class:selected={theme.current === key}
            role="radio"
            aria-checked={theme.current === key}
            onclick={() => theme.choose(key)}
          >
            <span class="theme-preview" data-theme={key} style:background={THEME_PREVIEWS[key]}>
              <span class="theme-preview-panel">
                <span class="theme-preview-line"></span>
                <span class="theme-preview-line short"></span>
                <span class="theme-preview-button"></span>
              </span>
            </span>
            <span class="theme-name">
              {option.name}
              {#if theme.current === key}
                <svg
                  class="theme-check"
                  viewBox="0 0 24 24"
                  width="16"
                  height="16"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2.5"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  aria-hidden="true"
                >
                  <path d="M5 12.5l4.5 4.5L19 7.5" />
                </svg>
              {/if}
            </span>
          </button>
        {/each}
      </div>
    </div>
  </div>
</section>

<style>
  .theme-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(132px, 1fr));
    gap: 12px;
  }

  .theme-card {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 6px 6px 10px;
    border: 1px solid var(--ui-border);
    border-radius: 10px;
    background: transparent;
    color: var(--ui-text);
    font-family: inherit;
    font-size: var(--font-size-md);
    font-weight: 700;
    text-align: left;
    cursor: pointer;
    transition:
      border-color 0.15s ease,
      box-shadow 0.15s ease;
  }

  .theme-card:hover {
    border-color: var(--ui-text-muted);
  }

  .theme-card:focus-visible {
    outline: 2px solid var(--ui-accent);
    outline-offset: 2px;
  }

  .theme-card.selected {
    border-color: var(--ui-accent);
    box-shadow: 0 0 0 1px var(--ui-accent);
  }

  .theme-preview {
    display: flex;
    align-items: flex-end;
    justify-content: center;
    height: 72px;
    padding: 16px 12px 0;
    border-radius: 6px;
    background: var(--snow);
    overflow: hidden;
  }

  .theme-preview-panel {
    display: flex;
    flex-direction: column;
    gap: 5px;
    width: 72%;
    height: 100%;
    padding: 8px;
    border: 1px solid var(--smoke);
    border-bottom: none;
    background: var(--white);
    border-radius: 5px 5px 0 0;
  }

  .theme-preview-line {
    display: block;
    width: 70%;
    height: 5px;
    border-radius: 3px;
    background: var(--black);
  }

  .theme-preview-line.short {
    width: 45%;
    background: var(--muted);
    opacity: 0.8;
  }

  .theme-preview-button {
    display: block;
    width: 34px;
    height: 10px;
    margin-top: auto;
    margin-bottom: 6px;
    border-radius: 3px;
    background: var(--blue);
  }

  .theme-name {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 0 4px;
  }

  .theme-check {
    margin-left: auto;
    color: var(--ui-accent);
  }
</style>
