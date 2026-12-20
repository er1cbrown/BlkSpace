# Prints one JSON location line about every 2 seconds.
# gpsd-http.mjs reads these lines when the gpsd daemon is not running.
Add-Type -AssemblyName System.Device
$watcher = New-Object System.Device.Location.GeoCoordinateWatcher("High")
$watcher.Start()
while ($true) {
  $permission = $watcher.Permission.ToString()
  $location = $watcher.Position.Location
  if ($permission -eq "Denied") {
    $line = '{"denied":true}'
  } elseif ($location.IsUnknown) {
    $line = '{"mode":0}'
  } else {
    $row = @{
      lat = $location.Latitude
      lon = $location.Longitude
      acc = $location.HorizontalAccuracy
    }
    if (-not [double]::IsNaN($location.Altitude)) {
      $row.alt = $location.Altitude
    }
    $line = $row | ConvertTo-Json -Compress
  }
  [Console]::Out.WriteLine($line)
  [Console]::Out.Flush()
  Start-Sleep -Seconds 2
}
