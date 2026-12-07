import * as React from 'react'
import { createPortal } from 'react-dom'
import { createSponsorUI } from './sponsor-ui'
import image from '../docs/images/sponsor-beichen-examples.jpg?inline'
import './sponsor.css'

export const { SponsorPage, SponsorNotice } = createSponsorUI(React, image, createPortal, 'desktop')
