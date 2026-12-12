import clubJson from '../../data/club.json'

/**
 * The club the board is prepared for, and the only place it's defined. One deployment
 * serves one club. In v1 its name and colors frame the interface, and its abbreviation
 * marks its own hitters on the board; the club is named in text only, never with a logo.
 */
export interface ClubProfile {
  /** The club's full name, as the frame shows it. */
  name: string
  /** The club's abbreviation as Baseball Savant writes it, such as a hitter's team: how the
   * board tells the club's own hitters. */
  abbreviation: string
  /** sRGB hex colors (#RRGGBB) that frame the interface. Data never uses them. */
  colors: {
    /** The frame's background: the header and footer. */
    primary: string
    /** Text and focus rings on the frame. */
    on_primary: string
    /** The stripe under the header and focus rings on the page. */
    accent: string
  }
}

/** The club this deployment serves, from data/club.json. */
export const committedClub: ClubProfile = clubJson
