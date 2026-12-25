/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// O Code logo silhouette path (pixel cloud + inner V/X emblem, 96x96 viewBox).
// The aquarium cannot use an SVG file directly because each fish renders the
// logo as live, same-document SVG geometry: fish.ts stores this path in a
// shared <symbol>, then renders clipped <use> slices with staggered CSS
// animations. That keeps the swimming-strip effect, currentColor species
// tinting, and auxiliary-window support while avoiding duplicate path parsing
// per fish.
export const VSCODE_LOGO_PATH = 'M42.78 18.87h9.44v3.5h7.08v4.66h4.72v3.5h3.54v4.66h3.54v8.16h8.26v3.5h3.54v3.5h4.72v4.66h2.36v11.65h-3.54v3.5h-2.36v1.17h-1.18v2.33h-3.54v3.5h-63.75v-3.5h-3.54v-3.5h-3.54v-3.5h-3.54v-11.65h2.36v-4.66h4.72v-3.5h3.54v-3.5h8.26v-8.16h3.54v-4.66h3.54v-3.5h4.72v-4.66h7.08v-3.5zM40.42 27.02v3.5h-5.9v3.5h-2.36v4.66h-2.36v1.17h-1.18v8.16h-10.62v3.5h-3.54v3.5h-2.36v1.17h-1.18v8.16h1.18v1.17h3.54v3.5h3.54v3.5h56.67v-3.5h3.54v-3.5h4.72v-9.32h-1.18v-1.17h-2.36v-3.5h-3.54v-3.5h-10.62v-8.16h-1.18v-1.17h-1.18v-3.5h-1.18v-1.17h-2.36v-3.5h-4.72v-3.5h-15.35zM34.51 41.01h4.72v3.5h3.54v5.83h3.54v4.66h2.36v-4.66h3.54v-5.83h3.54v-3.5h5.9v5.83h-4.72v5.83h-3.54v4.66h-2.36v1.17h-1.18v3.5h-1.18v1.17h1.18v2.33h1.18v1.17h1.18v1.17h1.18v1.17h-1.18v1.17h-1.18v-2.33h-1.18v-1.17h-1.18v-1.17h-2.36v1.17h-1.18v2.33h-1.18v1.17h-1.18v-1.17h-1.18v-1.17h2.36v-2.33h1.18v-2.33h1.18v-1.17h-1.18v-3.5h-1.18v-1.17h-2.36v-4.66h-3.54v-5.83h-3.54v-5.83z';
