export const apiFetch = async (url: string, method: string, body?: object, token?: string) => {
  try {
    console.log(`🔍 API Call: ${method} ${url}`);

    const options: RequestInit = {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(token && { 'Authorization': `Bearer ${token}` }),
      },
    }
    

    if(body && method !== 'GET' && method !== 'HEAD'){
      options.body = JSON.stringify(body);
      console.log(`📤 Request Body:`, JSON.stringify(body, null, 2));
    }

    const response = await fetch(url, options);
    console.log(`📥 Response Status: ${response.status} ${response.statusText}`);
    
    if (!response.ok) {
      const errorText = await response.text();
      console.log(`❌ Response Error:`, errorText);
      throw new Error(`HTTP ${response.status}: ${errorText}`);
    }
    
    const responseData = await response.json();
    console.log(`✅ Response Success: ${JSON.stringify(responseData).substring(0, 200)}...`);
    return responseData;
  } catch (error) {
    console.log(`🚨 Network Call Error for ${method} ${url}:`, error);
    throw error;
  }
}