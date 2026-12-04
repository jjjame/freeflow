<script lang="ts">
  import type { ActionData } from './$types';

  let { form }: { form: ActionData } = $props();
  let emailInput = $state<HTMLInputElement>();

  $effect(() => {
    if (form?.message) {
      emailInput?.focus();
    }
  });
</script>

<svelte:head>
  <title>Admin sign in | Freeflow</title>
</svelte:head>

<h1>Sign in</h1>
{#if form?.message}
  <p id="login-error" role="alert">{form.message}</p>
{/if}
<form method="post">
  <div class="field">
    <label for="email">Email</label>
    <input
      bind:this={emailInput}
      id="email"
      name="email"
      type="email"
      autocomplete="username"
      autocorrect="off"
      autocapitalize="none"
      spellcheck="false"
      enterkeyhint="next"
      required
      aria-invalid={form?.message ? 'true' : undefined}
      aria-describedby={form?.message ? 'login-error' : undefined}
    />
  </div>
  <div class="field">
    <label for="password">Password</label>
    <input
      id="password"
      name="password"
      type="password"
      autocomplete="current-password"
      enterkeyhint="done"
      required
      aria-invalid={form?.message ? 'true' : undefined}
      aria-describedby={form?.message ? 'login-error' : undefined}
    />
  </div>
  <button type="submit">Sign in</button>
</form>

<style>
  form {
    display: grid;
    gap: 1.5rem;
    max-width: 24rem;
  }

  .field {
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
  }

  label {
    font-weight: 600;
  }

  input,
  button {
    box-sizing: border-box;
    font: inherit;
    font-size: max(1rem, 1em);
    min-height: 44px;
    padding: 0.5rem;
  }

  button {
    cursor: pointer;
    justify-self: start;
    min-width: 44px;
    padding-inline: 1rem;
  }

  #login-error {
    border: 1px solid currentColor;
    max-width: 24rem;
    padding: 0.5rem;
  }
</style>
