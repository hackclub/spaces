<script>
  let { listMode = false } = $props();
</script>

<div class="space-card" class:list-mode={listMode}>
  <div class="space-header">
    <div class="space-identity">
      <span class="space-logo placeholder"></span>
      <span class="space-name"><span class="placeholder">My first space</span></span>
    </div>
    <div class="space-header-right"><span class="dot placeholder"></span></div>
  </div>
  <p class="space-meta">
    <span><span class="placeholder">Opened 3 days ago</span></span>
    <span class="space-created"><span class="placeholder">Created 12 Dec 2026</span></span>
  </p>
  <div class="space-actions">
    <div class="primary-actions"><span class="button placeholder"></span></div>
  </div>
</div>

<style>
  .space-logo {
    border-radius: 8px;
  }

  .dot {
    width: 26px;
    height: 26px;
    margin: 2px 0;
    border-radius: 50%;
  }

  .button {
    width: 96px;
    height: var(--control-height);
    border-radius: var(--radius-lg);
  }
</style>
