<script>
  let { ongetstarted } = $props();
  import '../styles/landing.css';
  import FlagIcon from '../assets/flag.svg?raw';
  import { SPACE_TYPE_LOGOS } from './spaceTypeIcons.js';

  const buildDate = import.meta.env.VITE_BUILD_DATE;
  const buildCommit = import.meta.env.VITE_BUILD_COMMIT;

  function handleGetStarted() {
    ongetstarted?.();
  }

  const typeSummaries = {
    'code-server': 'Write code in any language',
    intellij: 'Java and Kotlin projects',
    blender: '3D modeling and animation',
    kicad: 'Schematics and circuit boards',
    freecad: '3D CAD for parts and prototypes',
    onshape: 'Professional CAD, right in the browser',
    godot: '2D and 3D games',
    love2d: '2D games in Lua',
    renpy: 'Visual novels and story games',
    slick: 'Slack with themes and plugins',
  };

  const spaceTypes = Object.entries(typeSummaries).map(([type, summary]) => ({
    ...SPACE_TYPE_LOGOS[type],
    summary,
  }));

  const features = [
    {
      paths: [
        'M16.73 4.527a1 1 0 0 1 .77.973v8h4a1 1 0 0 1 .894 1.447l-6 12A1 1 0 0 1 14.5 26.5v-8h-4a1 1 0 0 1-.894-1.447l6-12a1 1 0 0 1 1.124-.526zM12.118 16.5H15.5a1 1 0 0 1 1 1v4.764l3.382-6.764H16.5a1 1 0 0 1-1-1V9.736L12.118 16.5zM26.852 21.726c-.26.408-.444.76-.553 1.09a2.21 2.21 0 0 0-.11.51 1.839 1.839 0 0 0 0 .348c.015.167.052.336.11.513.11.328.293.68.553 1.087.03.046.058.092.09.138.214.327-.202.744-.527.53a15.526 15.526 0 0 0-.138-.09c-.407-.262-.758-.447-1.085-.556a2.205 2.205 0 0 0-.509-.11 1.818 1.818 0 0 0-.346 0 2.205 2.205 0 0 0-.509.11c-.327.11-.678.294-1.085.555a7.978 7.978 0 0 0-.137.09c-.326.215-.74-.202-.526-.529l.09-.138c.255-.403.438-.75.546-1.076.058-.174.095-.34.11-.506a1.956 1.956 0 0 0 0-.367 2.253 2.253 0 0 0-.116-.506c-.11-.323-.297-.669-.558-1.07l-.09-.136c-.219-.325.191-.747.52-.535.046.03.092.06.138.088.415.26.771.443 1.103.55.177.057.347.092.516.105.11.01.217.01.326 0a2.23 2.23 0 0 0 .515-.11c.331-.11.686-.298 1.097-.562l.138-.09c.325-.215.741.202.526.53l-.052.078-.037.06zM9.852 6.726c-.26.408-.444.76-.553 1.09a2.21 2.21 0 0 0-.11.51 1.839 1.839 0 0 0 0 .348c.015.167.052.336.11.513.11.328.293.68.553 1.087.03.046.058.092.09.138.214.327-.202.744-.527.53a15.526 15.526 0 0 0-.138-.09c-.407-.262-.758-.447-1.085-.556a2.205 2.205 0 0 0-.509-.11 1.818 1.818 0 0 0-.346 0 2.205 2.205 0 0 0-.509.11c-.327.11-.678.294-1.085.555a7.978 7.978 0 0 0-.137.09c-.326.215-.74-.202-.526-.529l.09-.138c.255-.403.438-.75.546-1.076.058-.174.095-.34.11-.506a1.956 1.956 0 0 0 0-.367 2.253 2.253 0 0 0-.116-.506c-.11-.323-.297-.669-.558-1.07l-.09-.136c-.219-.325.191-.747.52-.535.046.03.092.06.138.088.415.26.771.443 1.103.55.177.057.347.092.516.105.11.01.217.01.326 0a2.23 2.23 0 0 0 .515-.11c.331-.11.686-.298 1.097-.562l.138-.09c.325-.215.741.202.526.53l-.052.078-.037.06z',
      ],
      title: 'Instant access',
      description: 'Launch your development environment from any device.',
    },
    {
      paths: [
        'M19.196 6.238C18.44 6.041 17.479 5.999 16 6c-1.479-.001-2.44.041-3.195.238-.606.15-.826.343-.976.551-.208.291-.451.872-.613 2.111-.119.895-.178 1.972-.202 3.315C12.316 12.052 13.951 12 16 12s3.684.052 4.986.215c-.024-1.343-.083-2.42-.201-3.315-.162-1.239-.406-1.82-.614-2.111-.15-.208-.37-.401-.976-.551zm3.797 6.403C22.894 4.897 21.803 4 16.001 4s-6.893.897-6.992 8.641c-2.604.885-3.008 2.911-3.008 7.359 0 7 1 8 10 8s10-1 10-8c0-4.448-.404-6.474-3.008-7.359zm-5.992 8.092a2 2 0 1 0-2 0V22a1 1 0 0 0 2 0v-1.267z',
      ],
      title: 'Your own space',
      description: 'Each space is isolated, and the files you save stay in it between sessions.',
    },
    {
      paths: [
        'M16 6C21.1 6 23.247 6.576 24.336 7.665C25.425 8.754 26 10.9 26 16C26 21.1 25.425 23.247 24.336 24.336C23.247 25.425 21.1 26 16 26C10.9 26 8.753 25.425 7.664 24.336C6.575 23.247 6 21.1 6 16C6 10.9 6.575 8.753 7.664 7.665C8.753 6.576 10.9 6 16 6ZM28 16C28 6 26 4 16 4C6 4 4 6 4 16C4 26 6 28 16 28C26 28 28 26 28 16Z',
        'M13.313 23.948C13.318 24.831 13.328 27.397 13.328 27.647H18.742C18.742 27.532 18.743 27.122 18.745 26.573C18.749 25.464 18.755 23.791 18.755 22.845C18.755 21.858 18.406 21.212 18.014 20.885C20.447 20.624 23 19.729 23 15.664C23 14.509 22.577 13.565 21.877 12.825C21.99 12.557 22.365 11.481 21.769 10.025C21.769 10.025 20.854 9.74 18.769 11.109C17.896 10.874 16.962 10.757 16.035 10.753C15.106 10.757 14.172 10.874 13.301 11.109C11.215 9.74 10.298 10.025 10.298 10.025C9.704 11.481 10.078 12.557 10.191 12.825C9.493 13.565 9.067 14.509 9.067 15.664C9.067 19.719 11.616 20.627 14.041 20.894C13.729 21.158 13.447 21.625 13.348 22.308C12.726 22.579 11.144 23.046 10.17 21.429C10.17 21.429 9.593 20.413 8.497 20.338C8.497 20.338 7.431 20.325 8.422 20.981C8.422 20.981 9.138 21.307 9.635 22.529C9.635 22.529 10.276 24.587 13.313 23.948Z',
      ],
      title: 'Works with GitHub',
      description: "Sign in with GitHub to clone and push from VS Code, IntelliJ, Godot and Ren'Py spaces.",
    },
  ];
</script>

<div class="landing">
  <a href="https://hackclub.com/">
    <img class="flag-banner" src="https://assets.hackclub.com/flag-orpheus-top.svg" alt="Hack Club" />
  </a>

  <section class="hero">
    <div class="hero-content">
      <div class="hero-logo" style="color: var(--red)">
        {@html FlagIcon}
      </div>
      <h1 class="hero-title">Hack Club Spaces</h1>
      <p class="hero-subtitle">Code from anywhere. Build anything.</p>
      <p class="hero-description">
        Cloud workspaces for Hack Clubbers: code in VS Code and IntelliJ, model in Blender, FreeCAD and Onshape, design
        circuits in KiCad, make games in Godot, LÖVE and Ren'Py, and chat on Slack in Slick.
      </p>
      <div class="hero-actions">
        <button class="btn btn-primary btn-hero" onclick={handleGetStarted}> Get started </button>
        <a href="https://hackclub.com" target="_blank" rel="noopener noreferrer" class="btn btn-secondary btn-hero">
          What is Hack Club?
        </a>
      </div>
    </div>
    <div class="hero-visual">
      <div class="browser-mockup">
        <div class="browser-header">
          <div class="browser-dots">
            <span class="dot red"></span>
            <span class="dot yellow"></span>
            <span class="dot green"></span>
          </div>
          <div class="browser-url">spaces.hackclub.com</div>
        </div>
        <div class="browser-content">
          <div class="code-preview">
            <div class="code-line">
              <span class="keyword">const</span> <span class="variable">dream</span> =
              <span class="string">"build something amazing"</span>;
            </div>
            <div class="code-line">
              <span class="keyword">const</span> <span class="variable">tools</span> = [<span class="string">
                "VS Code"
              </span>, <span class="string">"Blender"</span>, <span class="string">"KiCad"</span>];
            </div>
            <div class="code-line"></div>
            <div class="code-line">
              <span class="keyword">async function</span> <span class="function">stopDreaming</span>() {'{'}
            </div>
            <div class="code-line">
              <span class="keyword">&nbsp;&nbsp;await</span> <span class="function">joinHackClub</span>();
            </div>
            <div class="code-line">
              <span class="keyword">&nbsp;&nbsp;return</span> <span class="variable">dream</span>;
            </div>
            <div class="code-line">}</div>
          </div>
        </div>
      </div>
    </div>
  </section>

  <section class="features">
    <div class="features-container">
      <h2 class="section-title">Everything you need to build</h2>
      <p class="section-subtitle">Ten kinds of space, zero setup, right in your browser.</p>

      <ul class="kinds">
        {#each spaceTypes as spaceType}
          <li class="kind">
            <img class="kind-logo" src={spaceType.src} alt="" />
            <h3 class="kind-name">{spaceType.label}</h3>
            <p class="kind-summary">{spaceType.summary}</p>
          </li>
        {/each}
      </ul>

      <div class="features-grid">
        {#each features as feature}
          <div class="feature-card">
            <svg
              class="feature-icon"
              viewBox="0 0 32 32"
              fill="currentColor"
              fill-rule="evenodd"
              clip-rule="evenodd"
              aria-hidden="true"
            >
              {#each feature.paths as d}
                <path {d} />
              {/each}
            </svg>
            <h3 class="feature-title">{feature.title}</h3>
            <p class="feature-description">{feature.description}</p>
          </div>
        {/each}
      </div>
    </div>
  </section>

  <section class="code-section">
    <div class="code-section-container">
      <div class="code-section-content">
        <h2 class="section-title">Join the community</h2>
        <p class="section-subtitle">
          Connect with thousands of teen hackers on Slack, share your projects, and get help when you're stuck.
        </p>
        <a href="https://hackclub.com/slack" target="_blank" rel="noopener noreferrer" class="btn btn-primary btn-hero">
          Join Hack Club Slack
        </a>
      </div>
      <div class="code-section-visual">
        <div class="code-block">
          <div class="code-block-header">
            <span class="code-filename">hackclub.js</span>
          </div>
          <div class="code-block-content">
            <div class="code-line">
              <span class="keyword">async function</span> <span class="function">joinHackClub</span>() {'{'}
            </div>
            <div class="code-line">
              <span class="keyword">const</span> <span class="variable">slack</span> =
              <span class="string">"hackclub.com/slack"</span>;
            </div>
            <div class="code-line">
              <span class="keyword">const</span> <span class="variable">friends</span> =
              <span class="keyword">await</span> <span class="function">fetch</span>(<span class="variable">
                slack
              </span>);
            </div>
            <div class="code-line"><span class="keyword">return</span> <span class="variable">friends</span>;</div>
            <div class="code-line">}</div>
          </div>
        </div>
      </div>
    </div>
  </section>

  <section class="cta-section">
    <div class="cta-container">
      <h2 class="cta-title">Ready to start building?</h2>
      <p class="cta-subtitle">Join thousands of teen hackers creating amazing projects.</p>
      <button class="btn btn-primary btn-hero large" onclick={handleGetStarted}> Launch your space </button>
    </div>
  </section>

  <footer class="landing-footer">
    <div class="footer-content">
      <div class="footer-main">
        <div class="footer-brand">
          <p class="footer-brand-name"><span aria-hidden="true">{@html FlagIcon}</span>Hack Club Spaces</p>
          <p>Cloud workspaces for Hack Clubbers, free and open source.</p>
        </div>
        <nav class="footer-columns" aria-label="Footer">
          <div>
            <h2 class="footer-heading">Spaces</h2>
            <ul class="footer-links">
              <li>
                <a href="https://github.com/hackclub/spaces" target="_blank" rel="noopener noreferrer">Source code</a>
              </li>
              <li>
                <a href="https://github.com/hackclub/spaces/security/policy" target="_blank" rel="noopener noreferrer">
                  Report a security issue
                </a>
              </li>
            </ul>
          </div>
          <div>
            <h2 class="footer-heading">Hack Club</h2>
            <ul class="footer-links">
              <li><a href="https://hackclub.com" target="_blank" rel="noopener noreferrer">What is Hack Club?</a></li>
              <li><a href="https://hackclub.com/slack" target="_blank" rel="noopener noreferrer">Join the Slack</a></li>
              <li><a href="https://hackclub.com/clubs" target="_blank" rel="noopener noreferrer">Start a club</a></li>
              <li>
                <a href="https://hackclub.com/conduct" target="_blank" rel="noopener noreferrer">Code of conduct</a>
              </li>
            </ul>
          </div>
        </nav>
      </div>
      <div class="footer-bottom">
        <p>
          Made with <svg class="footer-heart" viewBox="0 0 24 24" width="15" height="15" role="img" aria-label="love">
            <path
              fill="currentColor"
              d="M12 21s-7.5-4.6-9.6-9.3C1 8.4 3 4.5 6.7 4.5c2.2 0 3.6 1.2 4.3 2.4h2c.7-1.2 2.1-2.4 4.3-2.4 3.7 0 5.7 3.9 4.3 7.2C19.5 16.4 12 21 12 21z"
            />
          </svg>
          by <a href="https://hackclub.com" target="_blank" rel="noopener noreferrer">Hack Club</a>
        </p>
        {#if buildDate}
          <p>
            Build {buildDate}{#if buildCommit}&nbsp;·&nbsp;<a
                href={`https://github.com/hackclub/spaces/commit/${buildCommit}`}
                target="_blank"
                rel="noopener noreferrer"
              >
                {buildCommit.slice(0, 7)}
              </a>{/if}
          </p>
        {/if}
      </div>
    </div>
  </footer>
</div>
