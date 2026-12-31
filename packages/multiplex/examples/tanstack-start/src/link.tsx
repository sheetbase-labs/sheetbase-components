import { Link } from "@tanstack/react-router";
import type { LinkComponent } from "example-notes";

/** The shared pages link by address; the router wants the parts. */
export const AppLink: LinkComponent = ({ href, children }) => {
  const url = new URL(href, "http://app");

  return (
    <Link to={url.pathname} search={Object.fromEntries(url.searchParams)}>
      {children}
    </Link>
  );
};
