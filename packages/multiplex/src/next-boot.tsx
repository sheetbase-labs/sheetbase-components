/*
 * Runs before Next does.
 *
 * In the app's own window it takes the first place among the `popstate`
 * listeners, which run in the order they were added: when Back belongs to a
 * pane in an iframe, Next must not hear of it.
 *
 * Inside a pane's iframe it marks the document, so CSS can hide the app's shell
 * before anything paints, and turns new history entries into replaced ones: an
 * iframe shares the browser's Back button, and the workspace keeps each pane's
 * history itself.
 */
const script = `(function(){var f=null;try{f=window.frameElement}catch(e){}if(!f||!f.hasAttribute("data-multiplex-frame")){window.addEventListener("popstate",function(e){var p=window.__multiplexPop;if(p)p(e)},true);return}document.documentElement.setAttribute("data-multiplex-framed","");var h=window.history,r=h.replaceState.bind(h);h.pushState=function(s,t,u){return r(s,t,u)}})()`;

/**
 * Put this first in the root layout's `<head>`, and `suppressHydrationWarning`
 * on its `<html>`.
 */
export function MultiplexBoot({ nonce }: { nonce?: string }) {
  return (
    <script
      nonce={nonce}
      suppressHydrationWarning
      // biome-ignore lint/security/noDangerouslySetInnerHtml: a constant, and the only way to run before hydration
      dangerouslySetInnerHTML={{ __html: script }}
    />
  );
}
