<script lang="ts">
  import { onMount } from 'svelte';
  let supported = $state(false);
  let ready = $state(false);
  let enabled = $state(false);
  let lead = $state(15);
  let subscription:PushSubscription|null = null;
  let registration:ServiceWorkerRegistration|undefined;
  let busy = $state(false);
  let message = $state('');

  async function send(data:Record<string,unknown>) {
    const response = await fetch('/api/push',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
    const result = await response.json();
    if (!response.ok) throw new Error(result.message ?? 'Настройки не сохранены.');
    return result as {enabled:boolean;lead:number};
  }
  onMount(() => {
    supported = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
    if (!supported) { ready = true; return; }
    void (async () => {
      try {
        registration = await navigator.serviceWorker.getRegistration();
        subscription = await registration?.pushManager.getSubscription() ?? null;
        if (subscription) ({enabled,lead} = await send({action:'status',endpoint:subscription.endpoint}));
      } catch (reason) { message = (reason as Error).message; }
      finally { ready = true; }
    })();
  });
  async function update(disable = false) {
    if (busy) return;
    busy = true;
    message = '';
    try {
      if (disable && subscription) {
        await send({action:'disable',endpoint:subscription.endpoint});
        enabled = false;
        await subscription.unsubscribe();
        subscription = null;
      } else {
        const permission = await Notification.requestPermission();
        if (permission !== 'granted') throw new Error('Разрешите уведомления в настройках браузера.');
        registration ??= await navigator.serviceWorker.getRegistration();
        if (!registration?.active) throw new Error('Обновите страницу после установки PWA.');
        if (!subscription) {
          const response = await fetch('/api/push');
          if (!response.ok) throw new Error('Сервер уведомлений недоступен.');
          const {publicKey} = await response.json();
          subscription = await registration.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:publicKey});
        }
        try {
          ({enabled,lead} = await send({action:'enable',endpoint:subscription.endpoint,keys:subscription.toJSON().keys,lead:Number(lead)}));
        } catch (error) {
          if (!enabled) { await subscription.unsubscribe(); subscription = null; }
          throw error;
        }
      }
    } catch (reason) { message = (reason as Error).message; }
    finally { busy = false; }
  }
</script>

<details class="library-block task-push"><summary>Уведомления</summary>
  {#if ready && !supported}<p>Браузер не поддерживает фоновые уведомления.</p>
  {:else if ready}
    <p>{enabled ? 'Подписка включена на этом устройстве.' : 'Фоновые уведомления выключены.'}</p>
    <div class="stack-form">
      <label>Когда уведомлять<select bind:value={lead}>
        <option value={0}>В момент срока</option><option value={5}>За 5 минут</option><option value={15}>За 15 минут</option>
        <option value={30}>За 30 минут</option><option value={60}>За час</option><option value={1440}>За день</option>
      </select></label>
      <button class="quiet" disabled={busy} onclick={() => update()}>{enabled ? 'Сохранить настройки' : 'Включить уведомления'}</button>
      {#if enabled}<button class="quiet" disabled={busy} onclick={() => update(true)}>Выключить уведомления</button>{/if}
    </div>
  {/if}
  {#if message}<p role="alert">{message}</p>{/if}
</details>
