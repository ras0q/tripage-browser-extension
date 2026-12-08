# TriPage

Mark items as read or unread from Chrome's side panel. Read items appear dimmed on the original page.

## Install

TriPage requires Chrome 116 or later.

1. Extract the ZIP.
2. Open `chrome://extensions` in Chrome and turn on **Developer mode**.
3. Click **Load unpacked** and select the extracted `list-read-marker` folder.

To update and keep your read status, overwrite the files in the folder Chrome already uses. Click **Reload** for the extension at `chrome://extensions`, then reload the target page.

## Use

1. Open the target site and click **TriPage** in the Chrome toolbar. If the icon is not pinned, select **TriPage** from Chrome's Extensions menu.
2. Approve Chrome's site permission prompt the first time you use TriPage on that site.
3. Check an item under **Unread** to mark it as read and dim its row. Uncheck it under **Read** to mark it as unread.

The side panel shows items from the active tab. Read status is saved in your current Chrome profile, and new items start unread. On enabled sites, TriPage dims read items automatically, including when the side panel is closed. Click **Disable on this site**, or remove site access in Chrome, to stop list detection and restore the original appearance. Re-enabling the site restores your saved read status.

## Ignore a list

Open **Manage lists** in the side panel. Each list shows up to three item titles and a count of any remaining items. Click **Ignore** to remove a list from the panel and clear its dimming. Under **Ignored lists**, click **Restore** to bring the list and its saved read status back.

Open **Suggested lists** and click **Enable** to track a list TriPage is unsure about. That choice is saved for the page route. Suggested lists do not appear under **Read** or **Unread** and do not dim items until enabled.

Ignored lists are saved in the current Chrome profile for the page route. Query changes such as filters and pagination keep the same setting. Lists without a stable HTML ID are matched by their position in the page structure, so a site layout change can require ignoring the list again.

Use **Copy diagnostics** in **Manage lists** to copy the detection rules, automatic tracking decision, item and identity counts, and the container's DOM location as JSON. The output includes DOM IDs when used to locate the container.

## Request a site-wide ignore rule

1. Ignore the misdetected list, then click **Report rule** under **Ignored lists**.
2. Review or edit the suggested CSS selector. TriPage shows how many elements it matches and whether it covers the ignored list on the current page.
3. Add a public example URL if useful, then click **Open GitHub draft**. On GitHub, describe what to exclude and what should still be detected before submitting the issue.

The draft includes the hostname, selector, and optional URL you enter. Keep private links and data out of public issues.

Reviewed rules go in [`rules/hosts.json`](rules/hosts.json) and ship with the extension. An `ignore` rule applies to the exact hostname and skips matching elements and their descendants during list detection. Use a selector specific to the unwanted UI and check that it preserves the real list on the example page and another page on the same host.

```json
{
  "example.com": {
    "ignore": ["[data-testid='status-navigation']"]
  }
}
```

## Detection and permissions

- The extension detects standard lists, table rows, and elements marked up as list items. It can also detect repeated cards when each has a distinct link or item ID.
- The extension skips navigation, toolbars, control-only rows, and groups of links that appear to filter the current page.
- The extension uses item IDs, links, or text to recognize items. For items identified by text alone, editing the text can make the item appear unread. Items with identical text and no distinct ID or link are omitted.
- When a row links to its own anchor, TriPage uses that link ahead of its other links and shows an excerpt of the row content. Timeline entries can also show the author's name.
- Table labels use the row header when available, so a status link can share the item URL without replacing the item name.
- TriPage uses temporary access to read the active tab URL when you click its toolbar icon. It reads page content and applies automatic dimming on sites you grant access to. The background worker keeps stored state separated by origin (scheme, hostname, and port).
