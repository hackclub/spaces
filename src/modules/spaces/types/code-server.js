export default {
  kind: "editor",
  category: "Code",
  versions: [
    { name: "code-server", githubRelease: "coder/code-server", note: "newest release, installed when a space is created", latestUrl: "https://github.com/coder/code-server/releases/latest" },
    { name: "Sandbox image", current: "vercel/sandbox/universal", note: "Vercel's default image", latestUrl: "https://vercel.com/docs/vercel-sandbox" }
  ],
  title: "VS Code Server",
  summary: "Web-based code editor",
  about: "VS Code in your browser, on its own Linux machine with a terminal, so you can install the languages and tools your project needs. Your files stay there between sessions.",
  description: "VS Code Server"
};
