# HTML dialog Notes

Dec 3, 2026 · @Aman Kumar

## What is `<dialog>`

`<dialog>` is a built-in HTML element for popups. It gives you a modal or non-modal window with focus handling, the Escape key and a backdrop, without a custom overlay or a library.

- **Modal** (`showModal()`): the page behind is dimmed and inert, focus stays inside, Escape closes it.
- **Non-modal** (`show()`): the page stays usable, for example for a small notification panel.
- Supported in all modern browsers.

Typical uses: delete confirmations, edit forms, login popups, "unsaved changes" warnings.

### Why use a form with `method="dialog"`?

`<dialog>` creates the popup itself. `method="dialog"` is not required to create or open a dialog; it provides a built-in way for a form inside the dialog to submit and close that dialog.

A `<dialog>` can always be opened and closed with JavaScript:

```html
<button type="button" id="openBtn">Open</button>

<dialog id="myDialog">
    <p>Hello from a dialog</p>
    <button type="button" id="closeBtn">Close</button>
</dialog>

<script>
    const dialog = document.querySelector("#myDialog");
    document.querySelector("#openBtn").onclick = () => dialog.showModal();
    document.querySelector("#closeBtn").onclick = () => dialog.close();
</script>
```

Use `<form method="dialog">` when the dialog presents choices or contains controls that map cleanly to a submit action:

- Submitting closes the dialog automatically.
- It does not send an HTTP request to the server.
- Constraint validation still runs before the submit closes the dialog.
- The submitting button's `value` becomes `dialog.returnValue`.
- A normal Enter-key submit works according to the form.

```html
<dialog id="confirmDialog">
    <form method="dialog">
        <p>Do you want to save your changes?</p>
        <button value="cancel">Cancel</button>
        <button value="save">Save</button>
    </form>
</dialog>
```

```javascript
const dialog = document.querySelector("#confirmDialog");
dialog.showModal();

dialog.addEventListener("close", () => {
    if (dialog.returnValue === "save") {
        console.log("Save changes");
    } else {
        console.log("Cancelled");
    }
});
```

For more complex work, such as saving to an API and closing only after success, use a normal form or a button that calls `dialog.close(...)` yourself. In that case, submit to JavaScript with `preventDefault()`, then close with a result when the operation succeeds.

| Approach | Use when | Closing behavior |
| --- | --- | --- |
| Buttons plus `dialog.close(value)` | One or more custom JavaScript actions need to decide whether to close | Script closes it |
| `<form method="dialog">` | Buttons represent dialog outcomes, such as Confirm/Cancel or Save/Delete | Successful submission closes it automatically |
| Normal `<form>` plus `preventDefault()` | Values must be sent to an API and the dialog closes only after a successful response | Script closes it after handling the response |

## Methods, events and attributes

| Item | Type | What it does |
| --- | --- | --- |
| `showModal()` | Method | Opens as a modal with backdrop, focus trap and Escape support |
| `show()` | Method | Opens as non-modal; the page stays interactive |
| `close(value)` | Method | Closes it and sets `returnValue` |
| `returnValue` | Property | String set by `close(value)` or by the clicked button in a `method="dialog"` form |
| `open` | Attribute | Present while the dialog is showing; don't use it to open a modal |
| `close` | Event | Fires after the dialog closes, for any reason |
| `cancel` | Event | Fires when the user presses Escape; call `preventDefault()` to block it |
| `::backdrop` | CSS pseudo-element | The dim layer behind a modal dialog |
| `<form method="dialog">` | HTML | Submitting closes the dialog and sends nothing to the server |

## Example 1: delete confirmation

A table of users where each Delete button opens one shared dialog. The dialog's `returnValue` tells us whether the user confirmed, and only then do we call the API.

```html
<table>
    <thead><tr><th>Name</th><th>Action</th></tr></thead>
    <tbody>
        <tr>
            <td>Ravi</td>
            <td><button type="button" class="delete-btn" data-id="1" data-name="Ravi">Delete</button></td>
        </tr>
        <tr>
            <td>Neha</td>
            <td><button type="button" class="delete-btn" data-id="2" data-name="Neha">Delete</button></td>
        </tr>
    </tbody>
</table>

<dialog id="deleteDialog" aria-labelledby="deleteTitle">
    <form method="dialog">
        <h2 id="deleteTitle">Delete user?</h2>
        <p>Delete <strong id="deleteName"></strong>? This cannot be undone.</p>
        <button value="cancel" autofocus>Cancel</button>
        <button value="confirm">Delete</button>
    </form>
</dialog>
```

```javascript
const dialog = document.querySelector("#deleteDialog");
let pendingId = null;

document.querySelectorAll(".delete-btn").forEach(btn => {
    btn.addEventListener("click", () => {
        pendingId = btn.dataset.id;
        document.querySelector("#deleteName").textContent = btn.dataset.name;
        dialog.showModal();
    });
});

dialog.addEventListener("close", async () => {
    if (dialog.returnValue !== "confirm") return;

    const res = await fetch(`/api/users/${pendingId}`, { method: "DELETE" });
    if (res.ok) {
        document.querySelector(`[data-id="${pendingId}"]`).closest("tr").remove();
    } else {
        alert("Delete failed.");
    }
});
```

How it works:

1. Clicking Delete stores the id, fills in the name and calls `showModal()`.
2. The buttons live in a `method="dialog"` form, so clicking one closes the dialog and sets `returnValue` to its `value`.
3. The `close` event runs the API call only when `returnValue` is `confirm`.
4. `autofocus` on Cancel makes the safe choice the default.

One gap: Escape and a backdrop click leave `returnValue` as it was, and it isn't reset between openings. To avoid reusing an old `confirm`, set `dialog.returnValue = ""` before calling `showModal()`.

## Example 2: edit form that saves to an ASP.NET Core API

A dialog with a form. The form uses `type="button"` for Cancel, and a submit handler validates, calls the API and closes the dialog only on success.

```html
<button type="button" id="editBtn">Edit profile</button>

<dialog id="editDialog" aria-labelledby="editTitle">
    <h2 id="editTitle">Edit profile</h2>
    <form id="editForm">
        <label>Name <input name="name" required maxlength="100"></label>
        <label>Email <input name="email" type="email" required></label>
        <p id="formError" role="alert" hidden></p>
        <button type="button" id="cancelBtn">Cancel</button>
        <button type="submit" id="saveBtn">Save</button>
    </form>
</dialog>
```

```javascript
const dialog = document.querySelector("#editDialog");
const form = document.querySelector("#editForm");
const errorBox = document.querySelector("#formError");

document.querySelector("#editBtn").onclick = () => {
    form.reset();
    errorBox.hidden = true;
    dialog.showModal();
};

document.querySelector("#cancelBtn").onclick = () => dialog.close("cancel");

form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const saveBtn = document.querySelector("#saveBtn");
    saveBtn.disabled = true;

    try {
        const res = await fetch("/api/profile", {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(Object.fromEntries(new FormData(form)))
        });

        if (res.ok) {
            dialog.close("saved");
        } else {
            errorBox.textContent = "Could not save. Check your input and try again.";
            errorBox.hidden = false;
        }
    } catch {
        errorBox.textContent = "Network error. Try again.";
        errorBox.hidden = false;
    } finally {
        saveBtn.disabled = false;
    }
});
```

The matching ASP.NET Core endpoint:

```csharp
public class UpdateProfileRequest
{
    [Required, StringLength(100)]
    public string Name { get; set; } = "";

    [Required, EmailAddress]
    public string Email { get; set; } = "";
}

[ApiController]
[Route("api/profile")]
public class ProfileController(IProfileService profiles) : ControllerBase
{
    [HttpPut]
    public async Task<IActionResult> Update(UpdateProfileRequest request, CancellationToken ct)
    {
        await profiles.UpdateAsync(request, ct);
        return NoContent();
    }
}
```

`IProfileService` is your own service registered in DI. In a real app, add `[Authorize]`, and send the anti-forgery token if you use cookie authentication.

Key points:

- Here the Save button is inside a normal form, so `e.preventDefault()` stops the page navigation.
- Do not use `method="dialog"` here: it closes the dialog immediately and skips the API call.
- The dialog closes only after the server accepts the data, so errors stay visible.
- Escape or Cancel closes without saving. Server-side validation is still required.

## Styling, accessibility and gotchas

```css
dialog {
    border: none;
    border-radius: 8px;
    padding: 1.5rem;
    max-width: 28rem;
    width: calc(100% - 2rem);
}
dialog::backdrop {
    background: rgba(0, 0, 0, 0.5);
}
dialog:not([open]) {
    display: none; /* only needed if you override display on dialog */
}
```

**Accessibility**

- Use `showModal()` so focus is trapped and the page behind is inert.
- Name the dialog with a heading and `aria-labelledby`.
- Put `autofocus` on the safest control, such as Cancel in a delete dialog.
- Focus returns to the opener when a modal closes.
- Show errors in an element with `role="alert"`.

**Naming a dialog: `aria-labelledby` vs `aria-label`**

Use `aria-labelledby` when the dialog has a visible heading, and `aria-label` when it has no visible text to point to. `aria-label` takes the name as a string.

```html
<!-- Visible heading: point to it -->
<dialog aria-labelledby="deleteTitle">
    <h2 id="deleteTitle">Delete user?</h2>
</dialog>

<!-- No visible heading: give the name as a string -->
<dialog aria-label="Image preview">
    <img src="photo.jpg" alt="Team photo from the 2026 offsite">
    <button type="button" aria-label="Close" id="closePreview">&times;</button>
</dialog>
```

The second example shows the most common use of `aria-label`: an icon-only button. The `×` symbol alone would be read as "times" or "multiplication", so `aria-label="Close"` gives it a proper name.

If both attributes are present, `aria-labelledby` wins. `aria-label` is not translated by browser page translation in every browser, so for text that users see, prefer a visible heading and `aria-labelledby`.

**Gotchas**

- Setting the `open` attribute shows a non-modal dialog: no backdrop, no focus trap.
- Calling `showModal()` on an already open dialog throws an error.
- Escape triggers `cancel` then `close`. Use `cancel` with `preventDefault()` if you must block closing, for example during a save.
- `returnValue` is not reset between openings. Clear it before `showModal()`.
- A `<button>` inside a dialog form without `type` submits the form. Set `type="button"` for non-submit buttons.
- There is no built-in close on backdrop click. Check `e.target === dialog` in a click handler, and keep padding on an inner wrapper so padding clicks don't count.
- Don't set `display: flex` or `grid` on `dialog` directly, since that overrides the closed state. Put the layout on an inner element.

**Backdrop click example**

```javascript
dialog.addEventListener("click", (e) => {
    if (e.target === dialog) dialog.close("cancel");
});
```

The CSS above puts padding on the dialog, so move that padding onto an inner wrapper `<div>` first, or clicks on the padding will also close it.
