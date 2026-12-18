/** Standard workspace pages: a readable, padded column inside the sheet. */
export default function PagesLayout({ children }: { children: React.ReactNode }) {
  return <div className="content">{children}</div>;
}
