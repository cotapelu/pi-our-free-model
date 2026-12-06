import * as React from "react";
import { createPortal } from "react-dom";
// Upstream imports the shared sponsor surface from its root `client/` folder.
// This repo keeps the ported data and day rule in `packages/core/sponsor.ts`
// and the render half beside this page (`./sponsor-ui.ts`), with the image and
// the stylesheet the console package ships.
import { createSponsorUI } from "./sponsor-ui";
import image from "../../console/sponsor-beichen-examples.jpg?inline";
import "../../console/sponsor.css";

export const { SponsorPage, SponsorNotice } = createSponsorUI(
  React,
  image,
  createPortal,
  "desktop",
);
