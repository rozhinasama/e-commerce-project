const workspaceTabs = {goal:t("هدف‌ها"),file:t("فایل‌ها"),event:t("تقویم")};
const workspaceExtensions = '.pdf,.txt,.md,.csv,.docx,.xlsx,.pptx,.png,.jpg,.jpeg,.webp,.zip,.mp3,.m4a,.wav';
const dayMs = 86400000;
const civilDate = value => new Date(value+'T00:00:00Z');
const dateKey = date => date.toISOString().slice(0,10);
const calendarLocale = locale === 'en' ? 'en-US-u-ca-gregory' : 'fa-IR-u-ca-persian';
const calendarDay = new Intl.DateTimeFormat(calendarLocale+'-nu-latn',{day:'numeric',timeZone:'UTC'});
const calendarMonth = new Intl.DateTimeFormat(calendarLocale,{month:'long',year:'numeric',timeZone:'UTC'});
const calendarDate = new Intl.DateTimeFormat(calendarLocale,{day:'numeric',month:'long',year:'numeric',timeZone:'UTC'});
const weekdays = locale === 'en' ? ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'] : ['ش','ی','د','س','چ','پ','ج'];
let openedWorkspace;

function todayInTehran() {
  const parts = new Intl.DateTimeFormat('en',{year:'numeric',month:'2-digit',day:'2-digit',timeZone:'Asia/Tehran'})
    .formatToParts(new Date());
  return ['year','month','day'].map(name=>parts.find(part=>part.type === name).value).join('-');
}

function workspaceEntry(reference,active,owned) {
  if (!online) return '';
  const action = active
    ? link(t("باز کردن فضای مشترک"),'workspace/'+reference)
    : owned ? link(t("مشاهده امکانات Plus"),'pricing','outline') : '';
  return `<section class="team-entry panel"><div><h2>${icon('team')} ${t("فضای مشترک پروژه")} <b class="plus-label" lang="en">Plus</b></h2>
    <p class="muted">${active ? t("فایل‌های تیم، هدف‌های قابل پیگیری و تقویم مشترک") :
      owned ? t("با Plus این پروژه یک فضای خصوصی برای همکاری اعضا دارد.") : t("فضای مشترک با Plus سازنده در دسترس اعضا قرار می‌گیرد.")}</p></div>${action}</section>`;
}

function workspacePage(reference) {
  const own = projectById(reference);
  const project = own || user().shared?.find(item=>item.id === reference);
  if (!online || !project) return empty(t("فضای پروژه پیدا نشد"),t("پروژه‌های حسابت را بررسی کن."),link(t("پروژه‌ها"),'projects'));
  const back = link(t("بازگشت به پروژه"),(own ? 'project/' : 'shared/')+reference);
  if (own ? !user().plus : !project.workspace) {
    return title(t("فضای مشترک پروژه"),esc(project.title),'Sintonia Plus') + workspaceEntry(reference,false,!!own) + back;
  }
  return `<div class="workspace-heading">
    ${title(esc(project.title),t("فایل‌ها، هدف‌ها و برنامهٔ زمانی اعضای همین پروژه"),t("فضای مشترک پروژه"))}
    <div class="actions">${back}<span class="plus-label" lang="en">Sintonia Plus</span></div></div>
    <div id="workspace-content" data-reference="${esc(reference)}"><p class="notice" role="status">${t("در حال دریافت فضای مشترک…")}</p></div>`;
}

function workspacePanel() {
  return $('#workspace-content');
}

async function loadWorkspace(focusAction='') {
  const panel = workspacePanel();
  if (!panel) return;
  const reference = panel.dataset.reference;
  const accountId = user().id;
  if (openedWorkspace?.reference !== reference || openedWorkspace.accountId !== accountId) {
    const saved = routeDraft();
    openedWorkspace = {reference,accountId,tab:'goal',month:todayInTehran(),selected:'',drafts:{goal:{},event:{}},
      ...saved?.workspace, pendingGoals:new Map()};
    if (saved?.form?.id === 'edit-workspace-goal') openedWorkspace.editDraft = saved.form;
  }
  const current = openedWorkspace;
  const previousData = current.data;
  if (previousData) renderWorkspace();
  if (current.busy) return;
  try {
    const data = await api('workspaces/'+reference);
    if (workspacePanel() !== panel || user()?.id !== accountId || current.busy || current.data !== previousData) return;
    current.data = data;
    renderWorkspace(focusAction);
    if (current.editDraft) {
      restoreFields($('#edit-workspace-goal'),current.editDraft.fields);
      current.editDraft = null;
    }
  } catch (error) {
    if (workspacePanel() !== panel || current.busy || current.data !== previousData) return;
    panel.innerHTML = `<p class="notice warning" role="alert">${esc(errorMessage(error))}</p>${button(t("تلاش دوباره"),'workspace-reload',{style:'outline'})}`;
  }
}

function sizeLabel(bytes) {
  return bytes >= 1024**2 ? (bytes / 1024**2).toLocaleString(displayLocale,{maximumFractionDigits:1})+t(" مگابایت")
    : fa(Math.max(1,Math.ceil(bytes / 1024)))+t(" کیلوبایت");
}

function workspaceRow(item, data) {
  const reference = openedWorkspace.reference;
  const canRemove = data.canEdit && (item.author === user().id || data.owner === user().id);
  const due = item.due ? calendarDate.format(civilDate(item.due)) : '';
  const details = [item.author_name,item.kind === 'file' ? sizeLabel(item.size) : due,
    item.starts ? item.starts.replace(/[0-9]/g,fa)+t(" تهران") : ''].filter(Boolean).map(esc).join(' · ');
  const headline = esc(item.title);
  const editing = item.kind === 'goal' && canRemove && openedWorkspace.editing === item.id;
  if (editing) return `<li class="workspace-item"><form id="edit-workspace-goal" class="stack inline-editor" data-id="${item.id}">
    ${input('title',t("ویرایش کار"),item.title,'required maxlength="120"')}
    <details><summary>${t("توضیحات و مهلت کار")}</summary><div class="stack form-actions">
      ${area('body',t("توضیحات (اختیاری)"),item.body,'maxlength="1200"')}
      ${input('due',t("مهلت میلادی (اختیاری)"),item.due,'type="date" min="1900-01-01" max="2199-12-31"')}
    </div></details>
    <p class="small-text form-error" role="alert"></p>
    <div class="actions"><button class="btn small" type="submit">${t("ذخیره")}</button>
    ${button(t("انصراف"),'workspace-edit',{style:'small outline'})}</div></form></li>`;
  const checked = openedWorkspace.pendingGoals.get(item.id)?.done ?? !!item.done;
  const label = item.kind === 'goal' && data.canEdit
    ? `<label class="goal-check"><input type="checkbox" data-goal-id="${item.id}" ${checked?'checked':''}><span dir="auto">${headline}</span></label>`
    : `<h3 dir="auto">${headline}${item.kind === 'goal' && item.done ? ' '+tag(t("انجام شد"),'alt') : ''}</h3>`;
  return `<li class="workspace-item"><div>${label}<p class="muted small-text">${details}</p>
    ${item.body ? `<p class="workspace-description">${esc(item.body)}</p>` : ''}</div><div class="actions">
    ${item.kind === 'file' ? `<a class="btn small outline" href="/api/workspaces/${reference}/${item.id}/download" download>${icon('download')}${t("دانلود")}</a>` : ''}
    ${item.kind === 'goal' && canRemove ? button(t("ویرایش"),'workspace-edit',{value:item.id,style:'small outline',glyph:'edit',form:("aria-label=\""+t("ویرایش")+" ")+headline+'"'}) : ''}
    ${canRemove ? button(t("حذف"),'workspace-remove',{value:item.id,style:'small outline',form:("aria-label=\""+t("حذف")+" ")+headline+'"'}) : ''}
    </div></li>`;
}

function calendarPanel(view, events) {
  const anchor = civilDate(view.month).valueOf();
  const first = anchor - (Number(calendarDay.format(new Date(anchor))) - 1) * dayMs;
  const firstDate = new Date(first);
  const leading = (firstDate.getUTCDay()+(locale === 'fa' ? 1 : 0)) % 7;
  const dates = [];
  let cursor = first;
  do {
    dates.push(new Date(cursor));
    cursor += dayMs;
  } while (Number(calendarDay.format(new Date(cursor))) !== 1);
  const counts = new Map();
  for (const event of events) counts.set(event.due,(counts.get(event.due) || 0)+1);
  const today = todayInTehran();
  const visible = events.filter(event=>view.selected ? event.due === view.selected :
    first <= civilDate(event.due).valueOf() && civilDate(event.due).valueOf() < cursor);
  visible.sort((a,b)=>(a.due+a.starts).localeCompare(b.due+b.starts));
  const grid = weekdays.map(day=>`<span class="calendar-weekday" aria-hidden="true">${day}</span>`);
  grid.push(...Array.from({length:leading},()=>'<span aria-hidden="true"></span>'));
  for (const date of dates) {
    const key = dateKey(date);
    const count = counts.get(key) || 0;
    const label = calendarDate.format(date) + (count ? comma+fa(count)+(locale === 'en' && count === 1 ? ' event' : t(" رویداد")) : '');
    grid.push(`<button class="calendar-day ${count?'has-event':''}" type="button" data-action="workspace-day" data-value="${key}"
      aria-label="${esc(label)}" aria-pressed="${view.selected === key}" ${today === key?'aria-current="date"':''}>
      ${fa(Number(calendarDay.format(date)))}${count?'<i aria-hidden="true"></i>':''}</button>`);
  }
  const listTitle = view.selected ? calendarDate.format(civilDate(view.selected)) : t("رویدادهای ماه");
  const chosen = view.selected || (today >= dateKey(firstDate) && today < dateKey(new Date(cursor)) ? today : dateKey(firstDate));
  return `<div class="calendar-layout"><section class="panel calendar-panel" aria-label="${t("تقویم ماهانه")}">
    <div class="row calendar-nav">${button(locale === 'en' ? 'Prev' : t("ماه قبل"),'workspace-month',{value:dateKey(new Date(first-dayMs)),style:'small outline',form:'aria-label="'+t("ماه قبل")+'"'})}
    <h3>${icon('event')} ${calendarMonth.format(firstDate)}</h3>${button(locale === 'en' ? 'Next' : t("ماه بعد"),'workspace-month',{value:dateKey(new Date(cursor)),style:'small outline',form:'aria-label="'+t("ماه بعد")+'"'})}</div>
    <div class="calendar-grid">${grid.join('')}</div></section>
    <div class="stack">${workspaceComposer(view,'event',chosen)}<section class="panel"><div class="row"><h3>${listTitle}</h3>${view.selected ? button(t("همهٔ ماه"),'workspace-day',{style:'small outline'}) : ''}</div>
    ${visible.length ? `<ul class="workspace-list">${visible.map(item=>workspaceRow(item,view.data)).join('')}</ul>` : ("<p class=\"muted\">"+t("رویدادی ثبت نشده است.")+"</p>")}</section></div></div>`;
}

function workspaceComposer(view, kind, chosen='') {
  if (!view.data.canEdit) return '';
  const draft = view.drafts[kind];
  const goal = kind === 'goal';
  return `<form id="workspace-form" class="panel stack workspace-composer" data-kind="${kind}">
    <h2>${icon(goal?'goal':'event')} ${goal?t("افزودن کار به چک‌لیست"):t("ثبت رویداد")}</h2>
    ${goal ? field('titles',t("کارهای تیم"),`<textarea name="titles" rows="3" required maxlength="2500"
      placeholder="${t("مثلاً مرور واژه‌ها&#10;تمرین مکالمه")}">${esc(draft.titles || '')}</textarea><small>${t("هر خط یک کار جدا در چک‌لیست می‌شود.")}</small>`) :
      `<div class="event-date">${icon('event')} <b>${calendarDate.format(civilDate(chosen))}</b><span class="muted small-text">${t("برای تغییر تاریخ، یک روز روی تقویم انتخاب کن.")}</span></div>
        <input type="hidden" name="due" value="${chosen}">
        ${input('title',t("عنوان رویداد"),draft.title,'required maxlength="120"')}
        ${input('starts',t("ساعت تهران (اختیاری)"),draft.starts,("placeholder=\""+t("۱۸:۳۰")+"\" dir=\"ltr\" maxlength=\"5\""))}
        ${area('body',t("توضیحات (اختیاری)"),draft.body,'maxlength="1200"')}`}
    <p class="small-text form-error" role="alert"></p>
    <div><button class="btn" type="submit">${icon('plus')} ${goal?t("افزودن کارها"):t("ثبت در تقویم")}</button></div>
  </form>`;
}

function renderWorkspace(focusAction='', focusValue='') {
  const panel = workspacePanel();
  const view = openedWorkspace;
  if (!panel || panel.dataset.reference !== view?.reference || !view.data) return;
  const {data,tab} = view;
  const goals = data.items.filter(item=>item.kind === 'goal');
  const files = data.items.filter(item=>item.kind === 'file');
  const events = data.items.filter(item=>item.kind === 'event');
  const done = goals.filter(item=>item.done).length;
  const used = files.reduce((total,item)=>total+item.size,0);
  const items = tab === 'goal' ? goals : files;
  const upcomingCount = events.filter(item=>item.due >= todayInTehran()).length;
  panel.innerHTML = `<div class="workspace-summary">
    <div><span>${icon('goal')} ${t("هدف‌های انجام‌شده")}</span><b>${fa(done)} ${t("از")} ${fa(goals.length)}</b></div>
    <div><span>${icon('file')} ${t("فایل‌های پروژه")}</span><b>${fa(files.length)}</b></div>
    <div><span>${icon('event')} ${t("رویدادهای پیش‌رو")}</span><b>${fa(upcomingCount)}</b></div></div>
    ${!data.canEdit ? `<p class="notice">${t(data.archived ? "این پروژه پایان یافته و فضای مشترک آن فقط خواندنی است." :
      "دسترسی تو به فضای پروژه فقط برای مشاهده است.")}</p>` : ''}
    <div class="workspace-toolbar">
      <div class="actions" aria-label="${t("بخش‌های فضای مشترک")}">${Object.entries(workspaceTabs).map(([key,label])=>
        button(label,'workspace-tab',{value:key,style:tab === key?'':'outline',glyph:key,form:`aria-pressed="${tab === key}"`})).join('')}</div>
      <div class="actions">${button(t("تازه‌سازی"),'workspace-reload',{style:'outline',glyph:'refresh'})}
      ${!data.canEdit ? '' : tab === 'file' ? button(t("بارگذاری فایل"),'workspace-add',{style:'soft',glyph:'plus'}) :
        button(tab === 'event'?t("ثبت رویداد"):t("افزودن کار"),'workspace-compose',{style:'soft',glyph:'plus'})}</div>
    </div>
    ${tab === 'event' ? calendarPanel(view,events) : `<div class="workspace-columns">
      <section class="panel">
        <div class="row"><h2>${icon(tab)} ${tab === 'goal' ? t("چک‌لیست تیم") : workspaceTabs[tab]}</h2>
        ${tab === 'file' ? `<small class="muted">${used ? sizeLabel(used) : t("۰")} ${t("از")} ${sizeLabel(data.storageLimit)}</small>` : ''}</div>
        ${tab === 'goal' && goals.length ? `<progress class="progress" max="${goals.length}" value="${done}" aria-label="${t("پیشرفت چک‌لیست")}"></progress>` : ''}
        ${items.length ? `<ul class="workspace-list">${items.map(item=>workspaceRow(item,data)).join('')}</ul>` :
          `<p class="muted">${tab === 'goal' ? t("هنوز کاری در چک‌لیست تیم ثبت نشده.") : t("هنوز فایلی به پروژه اضافه نشده.")}</p>`}
      </section>${tab === 'goal' ? workspaceComposer(view,'goal') : ''}</div>`}`;
  if (focusAction) {
    [...panel.querySelectorAll('[data-action="'+focusAction+'"]')]
      .find(control=>!focusValue || control.dataset.value === focusValue)?.focus();
  }
}

function addWorkspaceFile() {
  const view = openedWorkspace;
  if (!view?.data?.canEdit) return;
  openDialog(t("بارگذاری فایل"),`<form id="workspace-form" class="stack" data-kind="file">
    ${field('file',t("فایل پروژه"),`<input type="file" name="file" accept="${workspaceExtensions}" required>
      <small>${t("حداکثر")} ${sizeLabel(view.data.fileLimit)} ${t("برای هر فایل")}</small>`)}
    <p class="small-text form-error" role="alert"></p>
    <div><button class="btn" type="submit">${icon('plus')} ${t("ثبت در پروژه")}</button></div></form>`);
}

function updateWorkspace(view, method, body, itemId='', report=notify) {
  if (!view) return Promise.resolve(false);
  view.busy = true;
  view.queued = (view.queued || 0)+1;
  const result = (view.mutations || Promise.resolve()).then(async () => {
    try {
      if (user()?.id !== view.accountId) return false;
      const path = 'workspaces/'+view.reference+(itemId ? '/'+itemId : '');
      const data = await api(path,method,body);
      if (user()?.id !== view.accountId) return false;
      view.data = data;
      return true;
    } catch (error) {
      report(errorMessage(error));
      return false;
    } finally {
      view.busy = --view.queued > 0;
    }
  });
  view.mutations = result.catch(()=>{});
  return result;
}

function rememberWorkspaceDraft(control) {
  const kind = control.form?.dataset.kind;
  const draft = openedWorkspace?.drafts[kind];
  if (control.form?.id === 'workspace-form' && draft) draft[control.name] = control.value;
}

const normalizeClock = value => value.trim().replace(/[۰-۹٠-٩]/g,digit=>String('۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩'.indexOf(digit)%10));

async function saveWorkspaceForm(form,data) {
  const view = openedWorkspace;
  const kind = form.dataset.kind;
  const submit = form.querySelector('button[type=submit]');
  const report = message => {form.querySelector('.form-error').textContent = message;};
  if (submit.disabled || view.busy) return;
  report('');
  submit.disabled = true;
  try {
    let body;
    if (kind === 'goal') {
      const titles = data.titles.split(/\r?\n/).map(line=>line.trim()).filter(Boolean);
      if (!titles.length) return report(t("حداقل یک کار بنویس."));
      if (titles.length > 20 || titles.some(title=>Array.from(title).length > 120)) {
        return report(t("هر بار تا ۲۰ کار و هر کار حداکثر ۱۲۰ نویسه."));
      }
      body = {kind,titles};
    } else if (kind === 'event') {
      const starts = normalizeClock(data.starts);
      if (!data.title.trim()) return report(t("عنوان رویداد را بنویس."));
      if (starts && !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(starts)) return report(t("ساعت را به شکل ۱۸:۳۰ وارد کن."));
      body = {...data,kind,starts};
    } else {
      if (data.file.size < 1 || data.file.size > view.data.fileLimit) return report(t("حجم فایل باید بین ۱ بایت و ۲ مگابایت باشد."));
      body = {kind,title:data.file.name,data:(await fileData(data.file)).split(',')[1]};
    }
    if (!form.isConnected || !await updateWorkspace(view,'POST',body,'',report)) return;
    if (kind === 'event') {view.month = data.due;view.selected = data.due;}
    if (kind === 'file') closeDialog();
    else view.drafts[kind] = {};
    renderWorkspace(kind === 'file' ? 'workspace-add' : '');
    workspacePanel()?.querySelector('#workspace-form textarea, #workspace-form input[name="title"]')?.focus();
    notify(kind === 'goal' ? t("کارها به چک‌لیست اضافه شدند.") : kind === 'event' ? t("رویداد در تقویم ثبت شد.") : t("فایل در فضای مشترک ثبت شد."));
  } catch (error) {report(errorMessage(error));}
  finally {submit.disabled = false;}
}

async function saveGoalEdit(form, data) {
  const view = openedWorkspace;
  const itemId = form.dataset.id;
  const submit = form.querySelector('button[type=submit]');
  const report = message => {form.querySelector('.form-error').textContent = message;};
  if (submit.disabled || view.busy) return;
  if (!data.title.trim()) return report(t("عنوان کار را بنویس."));
  submit.disabled = true;
  try {
    if (!await updateWorkspace(view,'PATCH',data,itemId,report)) return;
    view.editing = '';
    renderWorkspace('workspace-edit',itemId);
    notify(t("کار ویرایش شد."));
  } finally {submit.disabled = false;}
}

handlers['workspace-tab'] = ({value}) => {
  if (openedWorkspace.busy) return;
  openedWorkspace.tab = value;
  renderWorkspace('workspace-tab',value);
};
handlers['workspace-month'] = ({value}) => {
  const direction = value < openedWorkspace.month ? 'first' : 'last';
  openedWorkspace.month = value;
  openedWorkspace.selected = '';
  renderWorkspace();
  workspacePanel()?.querySelector('.calendar-nav button:'+direction+'-child')?.focus();
};
handlers['workspace-day'] = ({value}) => {
  openedWorkspace.selected = value === openedWorkspace.selected ? '' : value;
  renderWorkspace('workspace-day',value);
};
handlers['workspace-add'] = addWorkspaceFile;
handlers['workspace-compose'] = () => $('#workspace-form textarea[name="titles"], #workspace-form input[name="title"]')?.focus();
handlers['workspace-edit'] = ({value}) => {
  if (openedWorkspace.busy) return;
  const previous = openedWorkspace.editing;
  openedWorkspace.editing = value;
  renderWorkspace(value ? '' : 'workspace-edit',previous);
  if (value) $('#edit-workspace-goal input')?.focus();
};
handlers['workspace-reload'] = () => loadWorkspace('workspace-reload');
handlers['workspace-remove'] = ({value}) => {
  const item = openedWorkspace.data.items.find(entry=>entry.id === value);
  if (!item) return;
  openDialog(t("حذف از فضای مشترک"),`<p>«${esc(item.title)}${t("» برای اعضای پروژه حذف می‌شود.")}</p>
    <div class="actions form-actions">${button(t("حذف"),'workspace-confirm-remove',{value})}${button(t("انصراف"),'close',{style:'outline'})}</div>`);
};
handlers['workspace-confirm-remove'] = async ({value}) => {
  if (!await updateWorkspace(openedWorkspace,'PATCH',{remove:true},value)) return;
  closeDialog();
  renderWorkspace('workspace-add');
  notify(t("از فضای مشترک حذف شد."));
};

function setWorkspaceGoal(control) {
  const view = openedWorkspace;
  const itemId = control.dataset.goalId;
  const pending = {done:control.checked};
  view.pendingGoals.set(itemId,pending);
  const write = updateWorkspace(view,'PATCH',{done:pending.done},itemId).then(() => {
    if (view.pendingGoals.get(itemId) === pending) view.pendingGoals.delete(itemId);
    if (view === openedWorkspace && workspacePanel() && user()?.id === view.accountId) {
      renderWorkspace();
      workspacePanel().querySelector('[data-goal-id="'+itemId+'"]')?.focus();
    }
  });
  return write;
}
