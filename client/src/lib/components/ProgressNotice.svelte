<script>
  import { onMount, onDestroy } from "svelte";

  export let expectedSeconds = 60;
  export let steps = [];
  export let done = false;

  let elapsed = 0;
  let timer;

  onMount(() => {
    const started = Date.now();
    timer = setInterval(() => {
      elapsed = (Date.now() - started) / 1000;
    }, 250);
  });

  onDestroy(() => clearInterval(timer));

  $: progress = Math.min(1, elapsed / expectedSeconds);
  $: overdue = !done && elapsed > expectedSeconds;
  $: percent = done ? 100 : Math.round(90 * (1 - (1 - progress) ** 2));
  $: stepIndex = Math.min(steps.length - 1, Math.floor(progress * steps.length));
  $: label = done ? "Ready!" : steps[stepIndex] || "";
  $: note = done ? "" : overdue ? "Taking longer than usual, but it's still going." : `Usually takes about ${expectedSeconds} seconds.`;
</script>

<div class="progress-notice" role="status" aria-live="polite">
  {#if label}
    <div class="progress-label">{label}</div>
  {/if}
  <div
    class="progress-track"
    class:overdue
    role="progressbar"
    aria-label={label || "Progress"}
    aria-valuemin="0"
    aria-valuemax="100"
    aria-valuenow={overdue ? undefined : percent}
  >
    <div class="progress-fill" class:done style="width: {percent}%"></div>
  </div>
  {#if note}
    <p class="progress-note">{note}</p>
  {/if}
</div>

<style>
  .progress-notice {
    margin-top: 12px;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .progress-label {
    font-size: var(--font-size-md);
    font-weight: 600;
    color: var(--black);
  }

  .progress-track {
    width: 100%;
    height: 8px;
    background: var(--smoke);
    border-radius: 4px;
    overflow: hidden;
  }

  .progress-fill {
    height: 100%;
    background: var(--ui-accent);
    border-radius: 4px;
    transition: width 0.25s linear;
  }

  .progress-fill.done {
    transition: width 0.3s ease-out;
  }

  .overdue .progress-fill {
    width: 35% !important;
    animation: progress-sweep 1.4s ease-in-out infinite;
  }

  @keyframes progress-sweep {
    from {
      transform: translateX(-100%);
    }
    to {
      transform: translateX(300%);
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .overdue .progress-fill {
      width: 100% !important;
      animation: none;
      opacity: 0.6;
    }
  }

  .progress-note {
    margin: 0;
    font-size: var(--font-size-sm);
    color: var(--ui-text-muted);
  }
</style>
