# TriPage

Mark items as read or unread from Chrome's side panel. Read items appear dimmed on the original page.

## Install

1. Extract the ZIP.
2. Open `chrome://extensions` in Chrome and turn on **Developer mode**.
3. Click **Load unpacked** and select the extracted `list-read-marker` folder.

To update and keep your read status, overwrite the files in the folder Chrome already uses. Click **Reload** for the extension at `chrome://extensions`, then reload the target page.

## Use

1. Open the target site and select **TriPage** from Chrome's Extensions menu to open the side panel.
2. Click **Enable on this site** and allow access when Chrome prompts you.
3. Check an item under **Unread** to mark it as read and dim its row. Uncheck it under **Read** to mark it as unread.

The side panel shows items from the active tab. Read status is saved in your current Chrome profile, and new items start unread. On enabled sites, TriPage dims read items automatically, including when the side panel is closed. Click **Disable on this site** to restore the original appearance. Re-enabling the site restores your saved read status.

## Ignore a list

Open **Manage lists** in the side panel. Each list shows up to three item titles and a count of any remaining items. Click **Ignore** to remove a list from the panel and clear its dimming. Under **Ignored lists**, click **Restore** to bring the list and its saved read status back.

Ignored lists are saved in the current Chrome profile for the page route. Query changes such as filters and pagination keep the same setting. Lists without a stable HTML ID are matched by their position in the page structure, so a site layout change can require ignoring the list again.

## Detection and permissions

- The extension detects standard lists, table rows, and elements marked up as list items. It can also detect repeated cards when each has a distinct link or item ID.
- The extension skips navigation, toolbars, control-only rows, and groups of links that appear to filter the current page.
- The extension uses item IDs, links, or text to recognize items. For items identified by text alone, editing the text can make the item appear unread. Items with identical text and no distinct ID or link are omitted.
- The extension uses tab URLs to follow the active tab. It reads and changes page content only on sites you enable.
