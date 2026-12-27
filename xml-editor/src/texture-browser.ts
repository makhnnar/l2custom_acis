import { textureApi, type TextureMeta, type PackageSummary } from "./texture-api.ts";
function el<K extends keyof HTMLElementTagNameMap>(tag: K, text = "", cls = "") {
  const node=document.createElement(tag); node.textContent=text; if (cls) node.className=cls; return node;
}
function button(text: string, action: () => void) {
  const b=el("button",text,"texture-button"); b.type="button"; b.onclick=action; return b;
}
function message(error: unknown) { return error instanceof Error ? error.message : String(error); }
function image(t: TextureMeta, size: number) {
  const img=el("img"); img.loading="lazy"; img.alt=t.name;
  img.src=textureApi.preview(t,size); return img;
}
export function fieldPreview(host: HTMLElement, reference: string) {
  host.replaceChildren();
  const stamp=String(++previewGeneration); host.dataset.preview=stamp;
  if (!reference) { host.append(el("small","No texture selected")); return; }
  host.append(el("small","Looking for preview…"));
  void textureApi.search(reference,"",0,true).then(({textures,total})=>{
    if (host.dataset.preview!==stamp) return;
    host.replaceChildren();
    const t=textures[0];
    if (!t) { host.append(el("small","Preview unavailable")); return; }
    const img=image(t,64); img.className="texture-mini";
    img.onerror=()=>{ img.remove(); host.append(el("small","Decode unavailable")); };
    host.append(img,el("small",total>1 ? "Multiple packages" : t.format+" · "+t.width+" × "+t.height));
  }).catch(()=>{ if(host.dataset.preview===stamp) host.replaceChildren(el("small","Preview unavailable")); });
}
let previewGeneration=0;
export function openTextureBrowser(current = "", apply?: (reference: string) => void) {
  const dialog=el("dialog","","texture-dialog");
  const head=el("header","","texture-head"); head.append(el("h2","Texture Library"),button("Close",()=>dialog.close()));
  const status=el("p","","texture-status"); status.setAttribute("role","status");
  const management=el("details","","texture-management"); management.append(el("summary","Manage packages"));
  const manage=el("div"); management.append(manage);
  const filters=el("div","","texture-filters");
  const search=el("input"); search.type="search"; search.placeholder="Search texture references"; search.value=current;
  const select=el("select"); select.setAttribute("aria-label","Filter by package");
  filters.append(search,select);
  const content=el("div","","texture-content"), grid=el("div","","texture-grid"), panel=el("aside","","texture-panel");
  const more=button("Load more",()=>void load(false));
  const results=el("div","","texture-results"); results.append(grid,more); content.append(results,panel);
  dialog.append(head,management,filters,status,content); document.body.append(dialog);
  let selected: TextureMeta | undefined, packages: PackageSummary[] = [], cursor: number|null=0, generation=0, timer=0, closed=false;
  const fail=(e:unknown)=>{ status.textContent=message(e); };
  dialog.onclose=()=>{closed=true; clearTimeout(timer); dialog.remove();};
  function show(t?: TextureMeta) {
    selected=t; panel.replaceChildren();
    for (const b of grid.querySelectorAll("button")) b.classList.toggle("selected",!!t && b.dataset.key===t.packageId+"-"+t.id);
    if (!t) { panel.append(el("p",current ? "Current reference: "+current : "Select a texture"),el("small",current ? "Preview unavailable until a matching texture is selected." : "")); return; }
    const frame=el("div","","texture-large"); const img=image(t,512);
    img.onerror=()=>{
      frame.replaceChildren(el("p","Preview unavailable"));
      void fetch(textureApi.preview(t,512)).then(async response=>{
        if (!response.ok) {
          const error=await response.json() as {error?:string};
          frame.replaceChildren(el("p",error.error??"Decode failed"));
        }
      }).catch(()=>{});
    };
    if (t.warning) frame.append(el("p",t.warning)); else frame.append(img);
    panel.append(frame);
    if (!t.warning) {
      const zoom=el("select"); zoom.setAttribute("aria-label","Preview zoom");
      for (const n of [1,2,4]) { const opt=el("option",n+"× zoom"); opt.value=String(n); zoom.append(opt); }
      zoom.onchange=()=>{ img.style.width=Math.min(t.width*Number(zoom.value),2048)+"px";
        img.style.maxWidth="none"; img.style.maxHeight="none"; };
      panel.append(zoom);
    }
    panel.append(el("strong",t.reference));
    const details=el("dl");
    for (const [k,v] of Object.entries({Package:t.packageName,Source:t.source,Dimensions:t.width+" × "+t.height,
      Format:t.format,Mipmaps:String(t.mipmaps),Decode:t.warning??"Available",GRP:t.referenceCheck})) details.append(el("dt",k),el("dd",v));
    panel.append(details);
    if (t.packageReference) panel.append(el("small","Package spelling: "+t.packageReference));
    const actions=el("div","","texture-actions");
    actions.append(button("Copy name",()=>{void navigator.clipboard.writeText(t.reference).then(()=>{status.textContent="Reference copied.";}).catch(fail);}));
    if (apply) actions.append(button("Apply",()=>{void (async()=>{
      try {
        const matches=await textureApi.search(t.reference,"",0,true);
        if (matches.total>1 && !window.confirm("Multiple packages contain this reference. Apply "+t.source+" ("+t.reference+")?")) return;
        if (t.referenceCheck.startsWith("Multiple GRP spellings:") &&
          !window.confirm(t.referenceCheck+". Apply the package spelling "+t.reference+"?")) return;
        apply(t.reference); dialog.close();
      } catch(e) { fail(e); }
    })();}));
    panel.append(actions);
  }
  async function load(reset: boolean) {
    const gen=++generation;
    if (reset) { cursor=0; grid.replaceChildren(); }
    if (cursor===null) return;
    try {
      const result=await textureApi.search(search.value,select.value,cursor);
      if (closed || gen!==generation) return;
      for (const t of result.textures) {
        const b=button("",()=>show(t)); b.className="texture-tile"; b.dataset.key=t.packageId+"-"+t.id;
        const frame=el("div","","texture-thumb");
        if (t.warning) frame.append(el("small","Unavailable"));
        else { const img=image(t,128); img.onerror=()=>frame.replaceChildren(el("small","Unavailable")); frame.append(img); }
        b.append(frame,el("span",t.name),el("small",t.packageName)); grid.append(b);
      }
      cursor=result.next; more.hidden=cursor===null;
      status.textContent=result.total+" textures";
      if (selected) for (const b of grid.querySelectorAll("button"))
        b.classList.toggle("selected",b.dataset.key===selected.packageId+"-"+selected.id);
    } catch(e) { fail(e); }
  }
  async function reloadPackages() {
    const data=await textureApi.packages(); packages=data.packages;
    const previous=select.value; select.replaceChildren(el("option","All packages")); select.options[0]!.value="";
    for (const p of packages) { const opt=el("option",p.name); opt.value=p.id; select.append(opt); }
    select.value=packages.some(p=>p.id===previous) ? previous : "";
    drawManage();
  }
  function drawManage() {
    manage.replaceChildren();
    for (const p of packages) {
      const row=el("div","","texture-package");
      row.append(el("span",p.name+" · "+p.count+" textures"+(p.error ? " · "+p.error : "")),
        button("Refresh",()=>{void textureApi.refresh(p.id).then(async()=>{await reloadPackages(); await load(true);}).catch(fail);}),
        button("Remove",()=>{void textureApi.remove(p.id).then(async()=>{show(); await reloadPackages(); await load(true);}).catch(fail);}));
      manage.append(row);
    }
    const browse=button("Choose UTX files",()=>{void browseRoots().catch(fail);}); manage.append(browse);
  }
  async function browseRoots() {
    const {roots}=await textureApi.roots();
    const picker=el("div","","texture-root-picker"); manage.append(picker);
    const chosen=new Map<string,{root:number;file:string}>();
    const filter=el("input"); filter.type="search"; filter.placeholder="Filter available files";
    const list=el("div","","texture-file-list");
    const draw=()=>{
      list.replaceChildren();
      for (const root of roots) {
        const heading=el("div","","texture-package");
        heading.append(el("strong",root.path+(root.error ? " · "+root.error : "")));
        if (root.files.length) heading.append(button("Add folder",()=>{
          void (async()=>{
            for (let i=0;i<root.files.length;i+=100) {
              const result=await textureApi.register(root.files.slice(i,i+100).map(file=>({root:root.id,file})));
              const errors=result.packages.filter(p=>p.error);
              if (errors.length) status.textContent=errors.map(p=>p.name+": "+p.error).join(" · ");
            }
            await reloadPackages(); await load(true);
          })().catch(fail);
        }));
        list.append(heading);
        for (const file of root.files.filter(f=>f.toLowerCase().includes(filter.value.toLowerCase())).slice(0,300)) {
          const key=root.id+":"+file, label=el("label"), check=el("input"); check.type="checkbox"; check.checked=chosen.has(key);
          check.onchange=()=>{if(check.checked) chosen.set(key,{root:root.id,file}); else chosen.delete(key);};
          label.append(check,document.createTextNode(file)); list.append(label);
        }
      }
      if (!roots.length) list.append(el("p","Configure UTX_DIRS on the server to add a texture folder."));
    };
    filter.oninput=draw; draw();
    picker.append(filter,list,button("Add selected",()=>{void textureApi.register([...chosen.values()]).then(async r=>{
      await reloadPackages(); await load(true);
      const errors=r.packages.filter(p=>p.error); if(errors.length) status.textContent=errors.map(p=>p.name+": "+p.error).join(" · ");
    }).catch(fail);}));
  }
  search.oninput=()=>{selected=undefined; show(); clearTimeout(timer); timer=window.setTimeout(()=>void load(true),180);};
  select.onchange=()=>{show(); void load(true);};
  show(); dialog.showModal();
  void (async()=>{
    try {
      await reloadPackages(); await load(true);
      if (current) {
        const match=await textureApi.search(current,"",0,true);
        if (!closed && match.total===1) show(match.textures[0]);
        else if (!closed && match.total>1) status.textContent="Current reference occurs in multiple packages. Select one to inspect.";
      }
    } catch(e) { fail(e); }
  })();
}
