/** What to do about a file this page can't manage: the app's own server may */
const HOW_TO_INSTALL = "https://github.com/gigliof/bach-to-basics#getting-started";

export function InstallLink() {
  return (
    <a
      href={HOW_TO_INSTALL}
      target="_blank"
      rel="noopener noreferrer"
      style={{
        color: "var(--color-accent-text)",
        fontWeight: 600,
        textDecoration: "underline",
        textUnderlineOffset: 2,
      }}
    >
      How to install the app
    </a>
  );
}
