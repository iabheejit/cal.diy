export type ZohoAuthCredentials = {
  access_token: string;
  refresh_token: string;
  expires_in: number;
  server_location: string;
};

export type FreeBusy = {
  fbtype: string;
  startTime: string;
  endTime: string;
};

/** Only the fields availability reads. All are optional because Zoho's list shape is only partly documented. */
export type ZohoEvent = {
  message?: string;
  isallday?: boolean;
  /** Milliseconds */
  duration?: number;
  transparency?: number;
  estatus?: string;
  attendees?: { email?: string; status?: string }[];
  dateandtime?: { start?: string; end?: string; timezone?: string };
  /** Zoho also gives the times at the top level, without an offset */
  start?: string;
  end?: string;
};

export type ZohoCalendarListResp = {
  calendars: {
    name: string;
    include_infreebusy: boolean;
    textcolor: string;
    isdefault: boolean;
    status: boolean;
    visibility: boolean;
    timezone: string;
    lastmodifiedtime: string;
    color: string;
    uid: string;
    description: string;
    privilege: string;
    private: {
      status: string;
      icalurl: string;
      htmlurl: string;
    };
    public: {
      icalurl: string;
      privilege: string;
      htmlurl: string;
    };
    reminders: {
      minutes: string;
      action: string;
    }[];
  }[];
};
