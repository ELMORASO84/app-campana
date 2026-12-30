// Canciones del celular, guardadas dentro de la app para no tener que buscarlas otra vez.
const db = () => new Promise((resolve, reject) => {
  const req = indexedDB.open('campana', 1);
  req.onupgradeneeded = () => req.result.createObjectStore('audios');
  req.onsuccess = () => resolve(req.result);
  req.onerror = () => reject(req.error);
});
const run = async (mode, action) => {
  const base = await db();
  return new Promise((resolve, reject) => {
    const tx = base.transaction('audios', mode);
    const req = action(tx.objectStore('audios'));
    tx.oncomplete = () => { base.close(); resolve(req.result); };
    tx.onabort = tx.onerror = () => { base.close(); reject(tx.error); };
  });
};
export const isFileId = (id) => /^f-[0-9a-z]+$/.test(id ?? '');
export const fileId = (file) => {
  let h = 7;
  for (const c of `${file.name}|${file.size}`) h = (h * 31 + c.codePointAt(0)) % 9007199254;
  return `f-${h.toString(36)}`;
};
export const putFile = (id, file) => run('readwrite', (s) => s.put(file, id));
export const getFile = (id) => run('readonly', (s) => s.get(id));
export const deleteFile = (id) => run('readwrite', (s) => s.delete(id));
// Borra los archivos que ya no están en la lista, para no ocupar espacio.
export async function cleanFiles(keep) {
  for (const id of await run('readonly', (s) => s.getAllKeys())) if (!keep.includes(id)) await deleteFile(id);
}
