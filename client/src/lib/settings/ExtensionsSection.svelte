<script>
  import ExtensionPicker from "../components/ExtensionPicker.svelte";
  import { errorMessage } from "../api/client.js";
  import * as usersApi from "../api/users.js";

  export let user;
  export let refreshUser;

  let vscodeExtensionsMessage = "";
  let vscodeExtensionsError = "";
  let savingExtensions = false;
  let vscodeExtensions = user.vscode_extensions;
  $: extensionsChanged = (vscodeExtensions || "") !== (user.vscode_extensions || "");
  $: if (extensionsChanged) vscodeExtensionsMessage = "";

  async function updateVSCodeSettings() {
    vscodeExtensionsMessage = "";
    vscodeExtensionsError = "";
    savingExtensions = true;

    try {
      const data = await usersApi.updateUser({ vscode_extensions: vscodeExtensions });
      vscodeExtensions = data.data.vscode_extensions;
      vscodeExtensionsMessage = "Saved. Your VS Code spaces will install these next time they start.";
      await refreshUser();
    } catch (err) {
      vscodeExtensionsError = errorMessage(err, "Couldn't save your extensions.", "Couldn't save your extensions. Please try again.");
      console.error(err);
    }
    savingExtensions = false;
  }
</script>

<section class="settings-section" aria-labelledby="extensions-heading">
  <div class="section-intro">
    <h2 id="extensions-heading">VS Code extensions</h2>
    <p>
      These install in all your VS Code spaces, in the background each time a space is created or started, so they
      can take a minute to show up. Removing one here doesn't uninstall it from spaces that already have it.
    </p>
    <p>
      They come from Open VSX, which has most of the VS Code Marketplace. A few Microsoft ones, like Pylance, C/C++
      and Live Share, aren't on it.
    </p>
  </div>

  <div class="settings-panel">
    <div class="row row-stack">
      <label class="row-label" for="vscode-extensions">Add an extension</label>
      <ExtensionPicker bind:value={vscodeExtensions} />
    </div>
    <div class="panel-footer">
      <div class="footer-status">
        {#if vscodeExtensionsMessage}<span class="text-success" role="status">{vscodeExtensionsMessage}</span>{/if}
        {#if vscodeExtensionsError}<span class="text-error" role="alert">{vscodeExtensionsError}</span>{/if}
        {#if extensionsChanged && !vscodeExtensionsError}<span class="text-muted">You have unsaved changes.</span>{/if}
      </div>
      <button class="btn btn-primary" on:click={updateVSCodeSettings} disabled={!extensionsChanged || savingExtensions}>
        {savingExtensions ? "Saving…" : "Save extensions"}
      </button>
    </div>
  </div>
</section>
