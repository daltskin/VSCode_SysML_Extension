/** Whether the selected language mode supports model tooling, regardless of filename. */
export function isModelDocument(document: { readonly languageId: string }): boolean {
    return document.languageId === 'sysml' || document.languageId === 'kerml';
}
