# Admin setup for a copied spreadsheet

The admin page requires a password chosen during setup. There is no default
password in the code. The app stores a salted hash, so an existing password
cannot be read back; an editor can set a new one instead.

## Check the spreadsheet ID first

Open the copied Google Sheet and find its ID in the spreadsheet URL:

```text
https://docs.google.com/spreadsheets/d/SPREADSHEET_ID/edit
```

In the copied sheet, open **Extensions > Apps Script** and compare that ID with
`spreadsheetId` near the top of `SongRequests.gs`. Replace it with the copied
sheet's ID if necessary, then save. Otherwise, setup and the app may access or
modify the original spreadsheet if the executing account has permission.

The ID in a web app URL such as
`https://script.google.com/macros/s/DEPLOYMENT_ID/exec?admin=1` identifies the
deployment, not the spreadsheet.

## Set or reset the admin password

1. In the Apps Script editor opened from your copied sheet, select
   `setupSongRequests` from the function dropdown and click **Run**.
2. Authorize the requested permissions if prompted. Return to the spreadsheet
   to respond to the setup dialog.
3. If asked whether to replace an existing password, confirm. Choose a unique
   password of at least 16 characters. It is visible while typing; do not share
   it.
4. Open your web app URL ending in `?admin=1` and sign in with that password.

Changing the password does not immediately invalidate existing admin sessions,
despite the setup dialog's wording. Their tokens expire after inactivity.

## Publish a code change

If you changed the spreadsheet ID or other code, update the existing web app
deployment: **Deploy > Manage deployments > Edit > New version > Deploy**.
Saving code alone does not update the existing `/exec` deployment.
