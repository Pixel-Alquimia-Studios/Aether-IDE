---
name: "Accessible Forms"
description: "Forms everyone can complete: programmatic labels, specific errors, focus management, autocomplete and validation UX"
---

# Accessible Forms

Forms are where accessibility failures cost users money and time. Get labels, errors and focus right.

## Labels: programmatic, not visual

```html
<label for="email">Correo electrónico</label>
<input id="email" type="email" name="email" autocomplete="email" required>

<!-- No visible room? Visually hide, NEVER remove programmatically -->
<label for="search" class="visually-hidden">Buscar</label>
<input id="search" type="search">

<!-- Groups: fieldset + legend -->
<fieldset>
  <legend>Método de envío</legend>
  <input type="radio" id="ship-1" name="shipping"><label for="ship-1">Estándar</label>
  <input type="radio" id="ship-2" name="shipping"><label for="ship-2">Express</label>
</fieldset>
```

- The **`<label for>` + `id`** link is what makes a click on the label focus the field AND what screen readers announce. `placeholder` is NOT a label: it vanishes on input and is often low contrast.
- Hint text: link it with `aria-describedby` so it's announced after the label.
- Mark required with `required`/`aria-required` AND visible text ("obligatorio") — a red asterisk alone means nothing to a screen reader.

## Errors: specific, visible, announced

```html
<label for="phone">Teléfono</label>
<input id="phone" type="tel" aria-invalid="true" aria-describedby="phone-error">
<p id="phone-error" role="alert">El teléfono debe tener 9 dígitos, por ejemplo 600 123 456</p>
```

The three-part standard:
1. **`aria-invalid="true"`** on the failing field.
2. **Error text next to the field** (not only a red banner at the top) with `role="alert"` or a summary container announced on submit.
3. **On submit failure: move focus** to the first invalid field (or an error summary with links that jump to each field). Silent failures strand users.

Error messages say **what happened and how to fix it**: "La tarjeta se rechazó: fondos insuficientes" beats "Error 402".

## Validation UX: don't be hostile

- Validate on **blur** (not on every keystroke — errors while typing the middle of an email are noise) and always on submit.
- Never clear what the user typed to show an error.
- Preserve inputs across failed submits (passwords are the exception).
- Use the right `type` (`email`, `tel`, `url`) + `inputmode`/`autocomplete` tokens (`autocomplete="cc-number"`) so mobile keyboards cooperate and browsers can autofill.

## Focus management in dynamic flows

- Wizard step change → focus the new step's heading.
- Inline "add row" → focus the first field of the new row.
- Modal with a form → trap focus, return it to the opener on close.
- Never let a submit handler leave focus on a removed button (focus resets to `<body>` — the user is lost).

## Quick audit checklist

- [ ] Every input has a programmatic label (click the label → field focuses)
- [ ] Required fields announced and visibly marked
- [ ] Errors: `aria-invalid` + adjacent text + focus moved on submit
- [ ] Full keyboard run: complete the form without a mouse, including date pickers and selects
- [ ] `autocomplete` tokens on identity/payment fields
- [ ] Screen reader pass: labels, hints and errors announce in a sane order
