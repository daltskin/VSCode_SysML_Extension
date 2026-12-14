/** Plain geometry shared by the layout modules: points and axis-aligned boxes, in px. */

export interface Point { readonly x: number; readonly y: number }
export interface Box { readonly x: number; readonly y: number; readonly width: number; readonly height: number }
