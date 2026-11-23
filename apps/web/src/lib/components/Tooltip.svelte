<script>
  let {
    text = "",
    placement = "bottom",
    align = "center",
    open = false,
    labelled = false,
    children
  } = $props();

  let dismissed = $state(false);

  function handleKeydown(event) {
    if (event.key === "Escape") dismissed = true;
  }
</script>

<svelte:window onkeydown={handleKeydown} />

<span
  class="tooltip-anchor"
  class:dismissed
  role="presentation"
  onmouseleave={() => (dismissed = false)}
  onfocusout={() => (dismissed = false)}
>
  {@render children?.()}
  {#if text}
    <span class="tooltip placement-{placement} align-{align}" class:open aria-hidden={labelled ? "true" : undefined}>{text}</span>
  {/if}
</span>

<style>
  .tooltip-anchor {
    position: relative;
    display: inline-flex;
    min-width: 0;
  }

  .tooltip {
    position: absolute;
    z-index: 30;
    width: max-content;
    max-width: 260px;
    padding: 4px 8px;
    border-radius: 6px;
    background: var(--ui-text);
    color: var(--ui-panel);
    font-family: Phantom Sans, sans-serif;
    font-size: var(--font-size-sm);
    font-weight: bold;
    line-height: 1.35;
    text-align: left;
    white-space: normal;
    pointer-events: none;
    box-shadow: 0 4px 12px rgba(0, 0, 0, 0.18);
    clip-path: inset(50%);
    opacity: 0;
    transition: opacity 0.12s ease-in-out;
  }

  .tooltip-anchor:hover > .tooltip,
  .tooltip-anchor:focus-within > .tooltip,
  .tooltip.open {
    clip-path: none;
    opacity: 1;
    transition-delay: 0.15s;
  }

  .tooltip-anchor.dismissed > .tooltip {
    clip-path: inset(50%);
    opacity: 0;
    transition-delay: 0s;
  }

  .placement-bottom {
    top: calc(100% + 6px);
  }

  .placement-top {
    bottom: calc(100% + 6px);
  }

  .align-start {
    left: 0;
  }

  .align-end {
    right: 0;
  }

  .align-center {
    left: 50%;
    translate: -50% 0;
  }

  @media (prefers-reduced-motion: reduce) {
    .tooltip {
      transition: none;
    }
  }
</style>
