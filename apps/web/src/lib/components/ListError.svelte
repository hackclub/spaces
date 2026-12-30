<script>
  let { message, onretry } = $props();
</script>

<div class="list-error" role="alert">
  <span>{message}</span>
  <button class="btn btn-secondary btn-sm" onclick={() => onretry?.()}>Try again</button>
</div>

<style>
  .list-error {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    margin-top: 10px;
    padding: 10px 12px;
    border-left: 3px solid var(--ui-danger);
    border-radius: 6px;
    background: color-mix(in srgb, var(--red) 10%, transparent);
    font-size: var(--font-size-md);
  }
</style>
